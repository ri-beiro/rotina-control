# Danone | Gestão Integrada de Segurança, Qualidade e Canhotos

Aplicação web para a rotina operacional: rotina diária, acompanhamento semanal (23 temas), plano de ação, Segurança, Qualidade, Canhotos (pendências por transportadora), cronograma mensal, evidências, apresentações executivas (PPTX/PDF) e importação da planilha Excel.

Stack: Next.js 15 (App Router) · React 19 · TypeScript · Tailwind v4 · Postgres (Supabase) · Supabase Storage · Zod · Recharts · PptxGenJS · jsPDF · ExcelJS.

## Segurança: leia antes de publicar

- **Controle de acesso por senha compartilhada.** Com `ACCESS_PASSWORD` e `ACCESS_SECRET` definidas, todas as páginas e APIs exigem a senha (cookie HttpOnly assinado com HMAC, válido por 30 dias). Em produção, sem essas variáveis, a aplicação **não serve nada** (resposta 503).
- **Não há contas individuais.** Todos que conhecem a senha têm o mesmo acesso, e o histórico registra as alterações como `sistema-local`. A senha não identifica quem fez cada alteração.
- **Sem a senha (`ALLOW_PUBLIC_ACCESS=true`), os dados NÃO são privados.** Qualquer pessoa com o link pode ver, alterar e excluir dados. Não use esse modo com dados reais.
- **Tudo passa pelo servidor.** O navegador nunca acessa o Postgres nem o Storage diretamente, e a chave `service_role` existe só no servidor. Nenhuma variável usa o prefixo `NEXT_PUBLIC_`.
- **RLS:** está ativa em todas as tabelas e não há nenhuma política. As roles `anon` e `authenticated` do Supabase não leem nem escrevem nada.
- **Demais proteções:**
  - validação Zod no servidor;
  - limite de requisições por IP e por ação;
  - validação real do tipo dos arquivos enviados (assinatura binária, não só a extensão);
  - auditoria de toda alteração (`audit_logs`, imutável);
  - registro de erros (`app_events`).

## Configuração (produção: Supabase + Vercel)

1. **Supabase:** crie um projeto (região `sa-east-1` recomendada).
2. **Migrations:** aplique-as com a conexão direta (porta 5432):
   ```bash
   DATABASE_URL="postgres://postgres:SENHA@db.SEU_PROJETO.supabase.co:5432/postgres" npm run db:migrate
   ```
   As migrations criam as tabelas, os triggers de auditoria e as políticas de RLS. Também criam os buckets privados `evidencias`, `apresentacoes` e `importacoes`, além da configuração base: frentes, os 23 temas e as listas de opções. **Nenhum dado de demonstração é inserido.**
3. **Vercel:** importe o repositório e cadastre as variáveis de `.env.example` em *Settings → Environment Variables*:
   - `DATABASE_URL`: use a URI do **pooler** (Transaction mode, porta 6543).
   - `SUPABASE_URL` e `SUPABASE_SERVICE_ROLE_KEY`.
   - `STORAGE_DRIVER=supabase`.
   - `ACCESS_PASSWORD` (16 caracteres ou mais) e `ACCESS_SECRET` (gere com `openssl rand -hex 32`).
4. **Deploy:** depois do deploy, abra o site, entre com a senha e vá em **Importação** para carregar a planilha.

### Armazenamento de arquivos

| `STORAGE_DRIVER` | Onde ficam evidências, exportações e planilhas | Requisitos |
|---|---|---|
| `supabase` | Supabase Storage (buckets privados) | `SUPABASE_URL` + `SUPABASE_SERVICE_ROLE_KEY` |
| `database` | Tabelas `app_files`/`app_file_parts` no Postgres (RLS sem políticas) | apenas `DATABASE_URL` |
| `local` | Disco (`.data/storage`) | somente desenvolvimento |

Nos drivers `database` e `local`:
- O envio vai direto para `/api/files/upload`, com link assinado (HMAC) e válido por 15 minutos.
- No driver `database`, o arquivo vai em partes de 3,5 MB, abaixo do limite de 4,5 MB por requisição das funções da Vercel.
- A leitura usa links assinados de 10 minutos, servidos em streaming.

O plano gratuito do Supabase oferece 500 MB de banco. Fotos ocupam esse espaço, então acompanhe o uso ou migre para o driver `supabase`.

### Banco: papel de aplicação

Recomenda-se que a aplicação use um papel próprio, sem privilégios de DDL, e não o usuário `postgres`:

```sql
create role rc_app login password '<senha forte>' bypassrls noinherit;
grant usage on schema public to rc_app;
grant select, insert, update, delete on all tables in schema public to rc_app;
grant usage, select on all sequences in schema public to rc_app;
grant execute on all functions in schema public to rc_app;
alter default privileges in schema public grant select, insert, update, delete on tables to rc_app;
alter default privileges in schema public grant usage, select on sequences to rc_app;
```

Conexão pela Vercel (pooler, modo transação):

```
postgres://rc_app.<ref>:<senha>@aws-<n>-<região>.pooler.supabase.com:6543/postgres
```

## Desenvolvimento local

```bash
npm install
cp .env.example .env.local   # ajuste DATABASE_URL e use STORAGE_DRIVER=local
npm run db:migrate
npm run dev
```

Em desenvolvimento, sem `ACCESS_PASSWORD`, o acesso é livre e os arquivos ficam em `.data/storage`.

| Comando | O que faz |
|---|---|
| `npm run dev` | Servidor de desenvolvimento |
| `npm run build` / `npm start` | Build e servidor de produção |
| `npm test` | Testes unitários (Vitest) |
| `npm run lint` / `npm run typecheck` | ESLint / TypeScript |
| `npm run db:migrate` | Aplica as migrations pendentes (idempotente) |
| `npm run db:restore -- arquivo.json --confirmar` | Restaura um backup (substitui todos os dados) |
| `npm run fixtures:planilhas` | Gera as planilhas de teste em `tests/fixtures/` |

## Backup e recuperação

- **Backup lógico:** em *Configurações → Backup* (ou `GET /api/backup`, que exige a senha) você baixa um JSON com todas as tabelas de dados.
- **Restauração:** exige um banco com as migrations aplicadas. O comando abaixo substitui **todos** os dados atuais, dentro de uma transação:
  ```bash
  DATABASE_URL=... npm run db:restore -- backup.json --confirmar
  ```
- **Arquivos:** os arquivos de evidências e de apresentações exportadas não entram no JSON. Copie os buckets do Storage à parte.
- **Supabase:** o plano pago oferece backups diários automáticos e PITR, que complementam o backup lógico.
- **Exclusão:** os registros usam exclusão lógica (`deleted_at`), então nada é apagado fisicamente pela interface.
- **Importação:** cada execução pode ser desfeita. O desfazer nunca apaga um registro alterado depois da importação.

## Importação da planilha

O importador segue 6 etapas: envio → análise → prévia → revisão → confirmação → resultado.

- **Origem da estrutura.** A planilha original não foi fornecida durante o desenvolvimento. Os mapeamentos de abas e colunas foram construídos a partir da estrutura descrita na especificação e são sugestões automáticas: a etapa de revisão permite ajustar aba → destino e coluna → campo antes de confirmar.
- **O que é ignorado:** fórmulas, erros de fórmula (`#DIV/0!` e outros), linhas vazias ou só formatadas, e espaços reservados.
- **Duplicidades:** são detectadas, inclusive quando o mesmo arquivo é enviado de novo.
- **Dados preservados:** a data de referência da semana é mantida, e a importação nunca cria ações, pendências ou evidências fictícias.
- **Relatórios:** o relatório de erros pode ser baixado em CSV.

`tests/fixtures/planilha-estrutura.xlsx` reproduz a estrutura descrita. Já `planilha-com-dados.xlsx` contém linhas **de teste** marcadas com "(teste)": use-a só em bancos de desenvolvimento.

## Apresentações

Cada geração salva um **snapshot imutável** dos dados usados: uma apresentação antiga não muda quando os dados atuais mudam. O mesmo motor de layout gera:

- a prévia no navegador;
- o PPTX, com gráficos e tabelas nativos e editáveis;
- o PDF.

Textos longos são reduzidos ou truncados, com aviso no editor.

## Estrutura

```
app/(app)/…            páginas (Server Components)
app/actions/…          Server Actions (validação + rate limit + log)
lib/domain/…           regras puras (datas em America/Sao_Paulo, prazos, aging, %)
lib/server/…           acesso a dados, storage, importador, exportação
lib/presentations/…    modelo e motor de layout dos slides
supabase/migrations/   esquema, auditoria/RLS, configuração base, views
scripts/               migrate, restore-backup
docs/                  arquitetura
```
