# Fase 1: análise e arquitetura

Projeto: **Danone | Gestão Integrada de Segurança, Qualidade e Canhotos**
Status: documento da Fase 1 (análise inicial). A implementação final está descrita no README.md; as decisões abaixo foram mantidas.

---

## 0. Situação encontrada

| Item | Situação |
|---|---|
| Repositório `rotina-control` | Vazio (sem commits). Não há projeto anterior a preservar. |
| Planilha Excel original | **Não encontrada**: não está no repositório, no ambiente nem no Google Drive conectado. |
| Logotipo Danone | Baixado de `danone.com`: PNG 177×180, versão vertical com a assinatura "ONE PLANET. ONE HEALTH". Resolução baixa para slides. |
| Cores oficiais | Extraídas do próprio logotipo oficial (amostragem de pixels): `#005EB8` (azul) e `#00ACED` (ciano). |

**Consequência:** esta análise usa a descrição detalhada da planilha que está no prompt (abas, campos, 23 temas, 20 atividades, listas de status). Os itens marcados com ⚠️ só podem ser confirmados com o arquivo real: cabeçalhos exatos, posições das colunas, fórmulas, validações de lista e a linha da semana de 21/12/2026. O importador (Fase 3) depende disso; as Fases 2 e 3 (exceto o mapeamento fino do importador) não dependem.

---

## 1. Leitura da planilha (a partir da especificação)

| Aba | Conteúdo real | O que vira no sistema |
|---|---|---|
| Plano | Visão geral, frentes e temas ⚠️ | `fronts`, `themes` (configuração) |
| Rotina diária | O prompt fala em 20 atividades, mas a lista transcrita tem **22** (6 diárias, 4 seg, 2 ter, 3 qua, 3 qui, 2 sex, 2 mensais) ⚠️ | `daily_routine_templates` (recorrência) |
| Semanal | 23 temas, 1 semana (21/12/2026, segunda-feira) | `weekly_periods` + `weekly_tracking` |
| Ações | Só estrutura, **sem ações preenchidas** | `action_plans` (nada a importar) |
| Transportadoras | Estrutura e fórmulas, **sem pendências** | `carrier_pending_items` (nada a importar) |
| Cronograma mensal | Referência Jan/2027, **sem atividades** | `monthly_schedule` (nada a importar) |
| Opções da lista suspensa | Status, tipos e frequências | Enums e `app_settings` |

Regras que a importação vai garantir: linhas formatadas ou só com fórmula não viram registros; o valor em cache de uma fórmula nunca substitui um campo de entrada; célula vazia continua `NULL` e não vira zero; a semana importada mantém a data de 21/12/2026.

### Fórmulas da aba Transportadoras (reimplementadas como regras de domínio)

| Campo | Regra |
|---|---|
| Dias em aberto | `(data_encerramento ?? hoje) − abertura` |
| Faixa (aging) | 0–30 / 31–60 / >60, calculada sobre "dias em aberto" |
| Dias sem retorno | `hoje − último contato`; `NULL` se encerrada |
| Último contato | Derivado: interação mais recente em `carrier_contacts` (não é digitado) |
| Dias para resposta | Primeira interação com `response_received = true` − abertura. Contato enviado não conta. |
| Crítica | Flag manual, com sugestão automática configurável (ex.: >60 dias ou valor acima de X) |

"Hoje" é sempre a data em `America/Sao_Paulo`, não a data UTC do servidor.

---

## 2. Arquitetura

```
Navegador (React / Next.js App Router)
   │  Server Components (leitura)  +  Server Actions (escrita)
   ▼
Camada de servidor Next.js (Vercel)
   ├─ middleware: controle de acesso + rate limit
   ├─ lib/validation (Zod)  ← mesmos schemas no form e no servidor
   ├─ lib/domain  (cálculos puros: prazos, aging, %, recorrência)
   ├─ lib/repositories (acesso a dados, sempre server-only)
   └─ lib/export (modelo de slide → React | PPTX | PDF)
   ▼
Supabase
   ├─ PostgreSQL (RLS ligado em todas as tabelas, sem policy para anon)
   ├─ Triggers de auditoria (append-only)
   └─ Storage: bucket privado "evidencias", URLs assinadas de curta duração
```

### 2.1 Decisões principais

1. **Todo acesso ao banco fica no servidor.** O navegador nunca recebe chave Supabase. A `service_role` fica só em variável sem `NEXT_PUBLIC_`, importada por módulos com `import "server-only"`. RLS fica ativado em todas as tabelas, sem nenhuma policy para `anon`/`authenticated`: a chave pública, mesmo vazada, não lê nem grava nada.
2. **Sem login não significa público, mas também não significa privado.** Uma URL na Vercel sem nenhuma barreira pode ser acessada por qualquer pessoa que a conheça. O sistema não vai afirmar que os dados estão privados nesse cenário. Proponho uma camada de acesso sem tela de login, a escolher (ver §6).
3. **Cálculos em um único lugar.** Regras de domínio (atraso, dias restantes, aging, dias sem retorno, %, recorrência, dia útil) são funções TypeScript puras em `lib/domain`, com testes unitários. Dashboard, telas, apresentações e exportações usam as mesmas funções, sem fórmula duplicada em SQL e TS.
4. **Integridade referencial nas associações.** Em vez de vínculos polimórficos (`record_type` + `record_id`, que o Postgres não valida), as tabelas de vínculo (`record_evidence`, origem da ação) têm uma FK opcional por tipo de registro, mais `CHECK (num_nonnulls(...) = 1)`. Cada vínculo aponta para um registro que existe de fato.
5. **Histórico imutável.** Um trigger genérico grava `INSERT/UPDATE/DELETE` em `audit_logs` (valores antigos e novos em `jsonb`, mais a lista de campos alterados). `audit_logs` e `action_history` bloqueiam `UPDATE`/`DELETE` por trigger. O operador é registrado como `sistema-local` (via `set_config('app.actor', …)`), sem inventar identidade.
6. **Exclusão controlada.** Registros operacionais usam `deleted_at` (lixeira), com exclusão definitiva só para rascunhos. Excluir uma evidência remove o vínculo; o arquivo só sai do Storage quando não resta nenhum vínculo.
7. **Rotina diária sem sobrescrever o passado.** Os modelos (`daily_routine_templates`) são versionados: editar um modelo cria uma nova versão com `valid_from`. As entradas do dia (`daily_routine_entries`) são criadas na primeira abertura da data, de forma idempotente (`UNIQUE(template_version_id, entry_date)`), e guardam uma cópia de nome e horário. Editar a rotina hoje não muda o que foi registrado ontem.
8. **Temas semanais alimentados pelos módulos.** Cada tema tem `measure_type` (`quantitativo` | `qualitativo`) e, quando possível, uma regra de apuração (ex.: tema 7 = inspeções de segurança realizadas na semana). O acompanhamento semanal mostra lado a lado o **apurado** pelos módulos e o **realizado** informado, sem sobrescrever o valor digitado. O percentual só é calculado para temas quantitativos com previsto > 0; nos qualitativos, é manual ou vem de critério de conclusão.
9. **Apresentações reproduzíveis.** Ao gerar, os dados usados são congelados em `presentation_snapshots` (`jsonb`). Slides são um modelo estruturado (`presentation_slides.content jsonb`) desenhado sobre uma grade em polegadas (16:9). O mesmo modelo é renderizado por três saídas: preview React, PptxGenJS (texto e gráficos nativos editáveis) e jsPDF (texto vetorial, gráficos desenhados como vetor e imagens na resolução original). Assim o PDF e o PPTX ficam iguais ao preview.
10. **Importação com staging e rollback.** O XLSX é lido no servidor com **ExcelJS** (lê validações de lista, fórmulas e valores em cache separadamente). As linhas vão para `import_runs`/`import_rows` (staging) com status por linha. A confirmação grava tudo em uma transação; cada registro criado carrega `import_run_id`, e "desfazer importação" remove exatamente esses registros, se ainda não tiverem sido editados. Duplicidade é verificada por chave natural (tema + semana; template + horário; transportadora + NF).
    *Por que não SheetJS:* a versão no npm (0.18.5) está desatualizada, e as versões novas são distribuídas por um CDN próprio.

### 2.2 Datas e fuso

- Colunas de calendário usam `date`; eventos usam `timestamptz`.
- "Hoje", semana (segunda a domingo, ISO) e mês são sempre resolvidos em `America/Sao_Paulo` com `date-fns` + `@date-fns/tz`.
- Dia útil: segunda a sexta, com tabela de feriados configurável (necessária para "último dia útil" do CRECO).

---

## 3. Modelo de dados

Todas as tabelas têm `id uuid default gen_random_uuid()`, `created_at` e `updated_at` (trigger), além de `deleted_at` quando há exclusão controlada. Enums são tipos Postgres quando a lista vem da planilha e é fixa; ficam em `app_settings` quando o usuário precisa editar.

### 3.1 Estrutura e configuração

| Tabela | Campos principais |
|---|---|
| `fronts` | `code` (`seguranca`/`qualidade`/`canhotos`), `name`, `color`, `sort_order` |
| `themes` | `front_id`, `number` (1–23), `name` (texto original), `expected_info`, `measure_type`, `auto_source` (regra de apuração, opcional), `active` |
| `app_settings` | `key`, `value jsonb`: logo, alertas (dias de antecedência), limites de aging, critério de "crítica", feriados, modelos de apresentação |

### 3.2 Rotina e semanal

| Tabela | Campos principais |
|---|---|
| `daily_routine_templates` | `name`, `description`, `time_label` (ex.: "08:00–08:20", "Início do turno", "Conforme cronograma"), `start_time`/`end_time` opcionais, `front_id` (nulo = transversal), `record_location`, `expected_delivery`, `recurrence jsonb` (`daily` / `weekly:[1..5]` / `monthly:last_business_day` / `monthly:until_day_2`), `version`, `valid_from`, `valid_to`, `lineage_id` |
| `daily_routine_entries` | `template_id`, `entry_date`, cópia de `name`/`time_label`, `status` (`pendente`/`realizada`/`reprogramada`/`nao_aplicavel`), `completed_at`, `rescheduled_to`, `notes`, `action_id?`, `weekly_tracking_id?` |
| `weekly_periods` | `week_start` (segunda, `UNIQUE`), `week_end`, `iso_year`, `iso_week`, `notes` |
| `weekly_tracking` | `weekly_period_id`, `theme_id` (`UNIQUE` juntos), `expected_info`, `planned numeric?`, `planned_text?`, `actual numeric?`, `actual_text?`, `manual_percent?`, `status` (`no_prazo`/`atencao`/`atrasado`/`concluido`), `highlights`, `deviations`, `pending_notes` |

`percent_achieved` não é armazenado; é calculado (evita valor velho no banco). O histórico de atualizações de cada tema vem de `audit_logs`.

### 3.3 Plano de ação

| Tabela | Campos principais |
|---|---|
| `action_plans` | `code` sequencial legível (ex.: `AC-0001`), `title`, `description`, `front_id`, `theme_id?`, `origin` (enum: manual, tema semanal, rotina, inspeção, NC, pendência crítica, ocorrência, cronograma), FKs de origem opcionais com `CHECK` de no máximo uma, `owner_name` (texto livre: responsável é um nome, não um usuário), `opened_on`, `due_date`, `original_due_date`, `priority`, `status` (`aberta`/`em_andamento`/`concluida`), `cause`, `correction_plan`, `expected_result`, `notes`, `completed_at`, `completion_notes` |
| `action_subtasks` | `action_id`, `title`, `done`, `due_date?`, `sort_order` |
| `action_comments` | `action_id`, `body`, `kind` (`comentario`/`atualizacao`); só inserção |
| `action_history` | `action_id`, `event` (`status_alterado`, `prazo_alterado`, `responsavel_alterado`, `comentario`, `evidencia`, `concluida`…), `old_value`, `new_value`, `at`; gerado por trigger, só inserção |

**Atrasada é derivada, não gravada:** `status ≠ concluida AND due_date < hoje`. Assim uma ação concluída nunca aparece como atrasada, e não depende de um job noturno para virar o status. Filtros e Kanban mostram "Atrasada" como coluna calculada, mantendo os 4 status pedidos.

### 3.4 Segurança

| Tabela | Uso |
|---|---|
| `safety_incidents` | Investigações: data, tipo (acidente, quase-acidente, incidente…), descrição, status, prazo, causa, data de encerramento. Ações corretivas = `action_plans` com origem nesta tabela. |
| `safety_trainings` | Treinamentos Danone/ECLA, motoristas, Road Safety: `category`, `audience`, `date`, `planned_count`, `participants_count`, pendências. Aderência calculada. |
| `safety_inspections` | Área (Operação/Adm/Pátio), data, responsável, `items jsonb` (item, conforme/não conforme, observação), desvios → ações. **Compartilhada com Qualidade** via `front_id` (ver nota). |
| `safety_observations` | Sphera: observação, risco, plano de mitigação, responsável, prazo, status |
| `activity_records` | Registros genéricos de DDS, Road Safety, campanhas, reuniões, ativações de qualidade e reuniões com transportadoras: `kind`, `front_id`, `date`, `topic`, `participants`, `result`, `decisions`, `notes`, `pending_notes` |
| `masterplan_items` | Ação prioritária, entrega, prazo, status, risco, `needs_leadership_support` |

### 3.5 Qualidade

| Tabela | Uso |
|---|---|
| `quality_defects` | Ocorrência, data, descrição, status de abertura, status de baixa, devolutiva da fábrica, prazo |
| `quality_inspections` | Área auditada, itens, desvios, reincidência (auto-detectada por item + área em inspeções anteriores), responsáveis |
| `quality_documents` | Nome, tipo, número, emissão, validade, responsável, arquivo. Situação (vigente / a vencer / vencido) é derivada da validade e da antecedência configurada. |
| `quality_nonconformities` | Descrição, data, origem, gravidade, status, tratativa |
| `quality_trainings` | Mesmo formato de `safety_trainings`, mais plano anual e reciclagem (`recycle_due_on`) |

> **Nota de modelagem:** treinamentos e inspeções de Segurança e de Qualidade têm a mesma estrutura. Mantenho os nomes de tabela pedidos (`safety_inspections`, `quality_inspections`) para clareza das frentes, com o mesmo componente de formulário reaproveitado. Não unifico em uma tabela só para não misturar as frentes.

### 3.6 Canhotos

| Tabela | Uso |
|---|---|
| `carriers` | Cadastro de transportadoras (nome único, contato, observações). *Não está na lista original, mas evita digitar o nome a cada pendência e permite o módulo "Transportadoras".* |
| `carrier_pending_items` | `carrier_id`, `document_number` (NF), `reason`, `amount numeric(14,2)`, `opened_on`, `status` (`aguardando_transportadora`/`em_tratativa`/`acordo_realizado`/`escalonada`/`encerrada`), `is_critical`, `closed_on`, `notes`. `UNIQUE(carrier_id, document_number)` entre itens não excluídos. |
| `carrier_contacts` | `pending_item_id`, `contact_at`, `channel`, `description`, `response_received bool`, `response_at?`, `response_summary`, `next_step` |
| `creco_records` | `reference_month`, `kind` (`semanal`/`mensal`), `reference_date`, `status`, tratativas, pendências, observações, `closed_on` |

### 3.7 Cronograma

`monthly_schedule`: `month` (primeiro dia), `type` (`inspecao`/`treinamento`/`campanha`/`reuniao_recorrente`/`outra`), `title`, `front_id`, `location`, `planned_date`, `owner_name`, `status` (`previsto`/`realizado`/`reprogramado`/`cancelado`), `done_date`, `rescheduled_from`, `action_id?`. Uma inspeção concluída no cronograma pode abrir o formulário de inspeção já vinculado.

### 3.8 Evidências

| Tabela | Uso |
|---|---|
| `evidence_files` | Um por arquivo físico ou link externo: `title`, `description`, `caption`, `taken_on`, `front_id`, `theme_id`, `evidence_type`, `storage_path` **ou** `external_url` (`CHECK` exatamente um), `mime_type`, `size_bytes`, `sha256` (evita armazenar o mesmo arquivo duas vezes), `width`/`height` |
| `evidence_albums` | `name`, `kind` (inspeção/treinamento/campanha/semana/tema/frente/reunião), `cover_evidence_id` |
| `evidence_album_items` | `album_id`, `evidence_id`, `sort_order` |
| `record_evidence` | `evidence_id` + uma FK opcional por tipo de registro (ação, entrada da rotina, tema semanal, inspeção, ocorrência, defeito, NC, documento, pendência, contato, CRECO, cronograma, registro de atividade) + `CHECK(num_nonnulls(...) = 1)` |

Semana e mês da evidência são derivados de `taken_on`, não guardados duas vezes. Caminho no Storage: `evidencias/{yyyy}/{mm}/{evidence_id}/{nome-normalizado}`. Limites iniciais: imagens até 15 MB, documentos até 25 MB, tipos validados pela assinatura do arquivo (magic bytes), não só pela extensão. Imagens ganham miniatura gerada no upload, para a galeria não baixar os originais.

### 3.9 Apresentações, auditoria e importação

| Tabela | Uso |
|---|---|
| `presentations` | `kind` (semanal/mensal/personalizada), `period_start`, `period_end`, `fronts[]`, `title`, `status` (rascunho/exportada) |
| `presentation_snapshots` | `presentation_id`, `data jsonb`, `generated_at`; imutável |
| `presentation_slides` | `presentation_id`, `position`, `layout`, `hidden`, `content jsonb` (títulos, textos, KPIs escolhidos, gráfico + séries, evidências + legendas) |
| `presentation_exports` | `presentation_id`, `format` (pdf/pptx), `storage_path`, `created_at`. *Adicionada para guardar cada arquivo exportado.* |
| `audit_logs` | `at`, `actor` (`sistema-local`), `table_name`, `record_id`, `operation`, `change_kind` (criação, edição, exclusão, status, prazo, responsável, upload, conclusão), `old_data`, `new_data`, `changed_fields[]`, `front_id?`; só inserção |
| `import_runs` / `import_rows` | Arquivo, hash, data, status (analisado/confirmado/cancelado/desfeito), resumo; linhas com aba, nº da linha, dados brutos, mapeamento, resultado e erro. *Adicionadas para rollback e relatório de erros.* |
| `rate_limits` | Contador por janela para escrita e upload (fallback se o WAF da Vercel não estiver disponível no plano) |

**Índices previstos:** todas as FKs; `(due_date) WHERE status <> 'concluida' AND deleted_at IS NULL`; `(entry_date)`; `(weekly_period_id, theme_id)`; `(carrier_id, status)`; `(planned_date)`; `audit_logs(table_name, record_id, at desc)`; busca global por `tsvector` com dicionário `portuguese` + `unaccent` nos títulos e descrições.

---

## 4. Organização do código

```
app/
  (app)/layout.tsx            sidebar + header + filtro global
  (app)/dashboard, rotina, semanal, acoes, seguranca, qualidade,
        canhotos, transportadoras, cronograma, evidencias,
        apresentacoes, historico, configuracoes, importacao
  api/evidencias/upload       upload via URL assinada
  api/apresentacoes/[id]/pptx|pdf
components/
  ui/                         shadcn/ui
  layout/  data-table/  charts/  forms/  evidence/  slides/
lib/
  domain/                     regras puras + testes
  validation/                 schemas Zod
  repositories/               queries server-only
  export/                     modelo de slide → pptx, pdf
  import/                     parser ExcelJS, mapeamento, deduplicação
  supabase/server.ts          cliente service_role (server-only)
supabase/migrations/          SQL versionado
supabase/seed/                configuração base (frentes, 23 temas, rotina)
tests/ unit/ integration/ e2e/
```

Filtros globais (frente, período, semana, mês, status) ficam na URL (`searchParams`): links compartilháveis, botão voltar funcionando e o mesmo estado em todos os gráficos. A preferência de visualização (tabela, Kanban, calendário) fica em `localStorage`.

---

## 5. Identidade visual

| Token | Valor | Origem |
|---|---|---|
| `--brand-blue` | `#005EB8` | Cor dominante do logotipo oficial em danone.com |
| `--brand-cyan` | `#00ACED` | Segunda cor do logotipo oficial |
| `--brand-cyan-soft` | `#60CBF4` | Tom claro do degradê do logotipo |
| Superfícies | branco e azuis muito claros derivados de `#005EB8` | — |
| Semânticas | verde (concluído), âmbar (atenção), vermelho (atraso/crítico) | Só para status, nunca decorativas |

Os valores serão conferidos com a folha de estilo do tema oficial assim que o CDN `static.aemcs.digital4danone.com` puder ser acessado. Por ora, vêm do próprio arquivo do logotipo.

**Logotipo:** o arquivo oficial obtido tem 177×180 px, suficiente para a sidebar, mas não para capas de slide e PDF. O sistema terá uma área em Configurações para enviar o logotipo oficial em alta resolução (SVG ou PNG transparente). Não vou redesenhar nem vetorizar a marca.

Tipografia: a fonte institucional da Danone não é distribuída publicamente. Uso **Inter** (licença aberta, ótima legibilidade em tabelas), configurável.

---

## 6. Decisões que dependem de você

1. **Planilha:** coloque o `.xlsx` na raiz do repositório (ou me diga o nome dele no Google Drive). Sem ela, o mapeamento do importador e os textos exatos da rotina e dos temas ficam por conta da transcrição do prompt.
2. **Restrição de acesso sem login** (recomendo a opção A):
   - **A.** Chave de acesso única: o middleware pede uma senha compartilhada uma vez e grava um cookie assinado e de longa duração. Funciona em qualquer plano da Vercel e não exige cadastro de usuários.
   - **B.** Vercel Password Protection: proteção nativa, mas é um recurso pago.
   - **C.** Totalmente público: não recomendo. Qualquer pessoa com o link veria e alteraria os dados.
3. **Supabase:** criar um projeto novo ou usar um existente? As ferramentas do Supabase e da Vercel estão conectadas nesta sessão e posso usá-las na Fase 8, com sua confirmação.
4. **Logotipo em alta resolução:** se tiver o arquivo oficial do manual de marca, ele substitui o PNG baixado.

---

## 7. Estratégia de testes

| Camada | Ferramenta | Cobertura |
|---|---|---|
| Unitário | Vitest | Prazos e atraso, %, aging, dias sem retorno, tempo de resposta, recorrência, último dia útil, deduplicação, mapeamento do importador, modelo de slides |
| Integração | Vitest + PGlite (Postgres em WASM) aplicando as migrations reais | Constraints, triggers de auditoria (imutabilidade), vínculos de evidência, import + rollback, RLS negando `anon` |
| Exportação | Vitest | PPTX gerado é reaberto e inspecionado (slides, textos editáveis, gráficos nativos); PDF tem o nº de páginas certo e o texto extraível |
| Interface | Playwright | Rotina do dia → evidência → ação → semanal → apresentação → download PDF/PPTX |

---

## 8. Próximo passo (Fase 2: fundação)

Next.js + TypeScript + Tailwind + shadcn/ui; migrations completas do modelo acima; seed de configuração (3 frentes, 23 temas, atividades da rotina conferidas com a planilha — **sem dados operacionais fictícios**); cliente Supabase server-only; layout com sidebar, header e filtro global; tokens de cor; middleware de acesso; base de testes rodando.
