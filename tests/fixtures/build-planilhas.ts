/**
 * Gera planilhas de TESTE com a estrutura descrita na especificação (a planilha original não foi fornecida).
 *  - planilha-estrutura.xlsx: espelha o arquivo recebido (23 temas, semana 21/12/2026, 20 atividades,
 *    Ações e Transportadoras só com cabeçalhos/fórmulas, Cronograma Jan/2027 vazio, listas de opções).
 *  - planilha-com-dados.xlsx: mesma estrutura com algumas linhas fictícias, usada SOMENTE em testes
 *    automatizados para validar importação, duplicidade e desfazer. Nunca importar em produção.
 * Uso: npx tsx tests/fixtures/build-planilhas.ts
 */
import ExcelJS from "exceljs";
import { join } from "node:path";

const here = join(process.cwd(), "tests", "fixtures");
const TEMAS: [number, string, string][] = [
  [1, "Investigações de Acidentes", "Segurança"], [2, "Treinamentos Danone e ECLA", "Segurança"], [3, "Sphera", "Segurança"], [4, "Masterplan", "Segurança"],
  [5, "Treinamentos de Motoristas", "Segurança"], [6, "DDS com Time ECLA e Danone", "Segurança"], [7, "Inspeções de Segurança (Operação, Adm e pátio)", "Segurança"],
  [8, "Road Safety", "Segurança"], [9, "Campanhas de Segurança", "Segurança"], [10, "Reuniões de Segurança", "Segurança"], [11, "Defeitos Técnicos", "Qualidade"],
  [12, "Inspeções de Qualidade (Operação, Adm e pátio)", "Qualidade"], [13, "Documentações de Qualidade", "Qualidade"], [14, "Treinamentos de Qualidade DNN e ECLA", "Qualidade"],
  [15, "Ativações de Qualidade", "Qualidade"], [16, "Não Conformidades", "Qualidade"], [17, "Reuniões de Qualidade", "Qualidade"], [18, "Pendências com Transportadoras", "Canhotos"],
  [19, "Tratativas com Transportadoras", "Canhotos"], [20, "SLA das Transportadoras", "Canhotos"], [21, "Reuniões com Transportadoras", "Canhotos"], [22, "Pendências Críticas", "Canhotos"], [23, "CRECO", "Canhotos"],
];
const ROTINA: [string, string][] = [
  ["Checar ocorrências das últimas 24h", "08:00–08:20"], ["Checar defeitos técnicos e não conformidades", "08:20–08:40"], ["Acompanhar o DDS (ECLA e Danone)", "Início do turno"],
  ["Canhotos: cobrar transportadoras", "09:00–09:45"], ["Executar inspeção ou treinamento do cronograma", "Conforme cronograma"], ["Salvar evidências e atualizar ações", "17:00–17:20"],
  ["Reunião com a Joice", "Segunda-feira"], ["Apresentar resultados da semana anterior", "Segunda-feira"], ["Registrar decisões, novas ações e prazos", "Segunda-feira"],
  ["Planejar a semana", "Segunda-feira"], ["Inspeção de Segurança", "Terça-feira"], ["Atualização dos treinamentos", "Terça-feira"], ["Inspeção de Qualidade", "Quarta-feira"],
  ["Revisão da documentação", "Quarta-feira"], ["Reunião com transportadoras ofensoras", "Quarta-feira"], ["Atualizar Masterplan e campanhas/ativações", "Quinta-feira"],
  ["Fechar o acompanhamento semanal dos 23 temas", "Quinta-feira"], ["Consolidar canhotos, aging, valores e SLA", "Quinta-feira"], ["Montar apresentação semanal", "Sexta-feira"],
  ["Fechar CRECO consolidado", "Último dia útil"],
];

async function build(withData: boolean) {
  const wb = new ExcelJS.Workbook();
  const plano = wb.addWorksheet("Plano");
  plano.addRow(["Plano de acompanhamento · Segurança, Qualidade e Canhotos"]);
  plano.addRow([]);
  plano.addRow(["Frente", "Objetivo", "Responsável"]);
  plano.addRow(["Segurança", "Acompanhar os temas de segurança", null]);
  plano.addRow(["Qualidade", "Acompanhar os temas de qualidade", null]);
  plano.addRow(["Canhotos", "Reduzir pendências de canhotos", null]);

  const rot = wb.addWorksheet("Rotina diária");
  rot.addRow(["Rotina diária"]);
  rot.addRow(["Atividade", "Horário", "Frequência", "Onde registrar", "Status"]);
  for (const [a, h] of ROTINA) rot.addRow([a, h, /feira|útil/.test(h) ? h : "Diária", null, null]);
  if (withData) rot.addRow(["Conferir painel de indicadores (teste)", "16:00–16:15", "Diária", "Sistema", null]);

  const sem = wb.addWorksheet("Semanal");
  sem.addRow(["Acompanhamento semanal"]);
  sem.addRow(["Semana:", new Date(Date.UTC(2026, 11, 21))]);
  sem.getCell("B2").numFmt = "dd/mm/yyyy";
  sem.addRow(["Nº", "Tema", "Frente", "Informação esperada", "Previsto", "Realizado", "%", "Status", "Observações"]);
  for (const [n, t, f] of TEMAS) {
    const r = sem.addRow([n, t, f, null, null, null, null, null, null]);
    r.getCell(7).value = { formula: `IFERROR(F${r.number}/E${r.number},"")`, result: "" } as never;
  }
  if (withData) {
    const r1 = sem.getRow(4); r1.getCell(5).value = 4; r1.getCell(6).value = 3; r1.getCell(8).value = "Atenção"; r1.getCell(9).value = "Uma investigação aguardando assinatura (teste)";
    const r2 = sem.getRow(14); r2.getCell(4).value = "Quantidade de defeitos tratados (teste)"; r2.getCell(5).value = 10; r2.getCell(6).value = 10; r2.getCell(8).value = "Concluído";
  }
  sem.getCell("H4").dataValidation = { type: "list", allowBlank: true, formulae: ["'Opções da lista suspensa'!$A$2:$A$5"] };

  const ac = wb.addWorksheet("Ações");
  ac.addRow(["Nº", "Ação", "Frente", "Tema", "Responsável", "Data de abertura", "Prazo", "Prioridade", "Status", "Dias para o prazo", "Observações"]);
  for (let i = 2; i <= 30; i++) ac.addRow([null, null, null, null, null, null, null, null, null, { formula: `IF(G${i}="","",G${i}-TODAY())`, result: "" }, null]);
  if (withData) {
    ac.getRow(2).values = ["A-01", "Revisar sinalização do pátio (teste)", "Segurança", "7", "Equipe de SST", new Date(Date.UTC(2026, 10, 30)), new Date(Date.UTC(2027, 0, 15)), "Alta", "Em andamento", { formula: "IF(G2=\"\",\"\",G2-TODAY())", result: 30 }, null] as never;
    ac.getRow(3).values = [null, "Ação com prazo inválido (teste)", "Qualidade", null, null, new Date(Date.UTC(2026, 11, 10)), "31/02/2027", "Média", "Aberta"] as never;
    ac.getRow(4).values = [null, "Ação sem frente (teste)", null, null, null, null, null, null, "Aberta"] as never;
  }

  const tr = wb.addWorksheet("Transportadoras");
  tr.addRow(["Transportadora", "Documento / NF", "Motivo", "Valor (R$)", "Abertura", "Dias em aberto", "Faixa (aging)", "Último contato", "Status", "Dias sem retorno", "Crítica", "Dias para resposta", "Observação"]);
  for (let i = 2; i <= 40; i++) {
    tr.addRow([null, null, null, null, null,
      { formula: `IF(E${i}="","",TODAY()-E${i})`, result: "" }, { formula: `IF(F${i}="","",IF(F${i}<=30,"0-30",IF(F${i}<=60,"31-60","60+")))`, result: "" },
      null, null, { formula: `IF(H${i}="","",TODAY()-H${i})`, result: "" }, { formula: `IF(F${i}="","",IF(F${i}>60,"Sim","Não"))`, result: "" },
      { formula: `IF(H${i}="","",H${i}-E${i})`, result: "" }, null]);
  }
  tr.getCell("F41").value = { formula: "1/0", result: { error: "#DIV/0!" } } as never;
  if (withData) {
    const set = (row: number, vals: Record<string, unknown>) => { for (const [c, v] of Object.entries(vals)) tr.getCell(`${c}${row}`).value = v as never; };
    set(2, { A: "Transportadora Beta (teste)", B: "NF 1001", C: "Canhoto não devolvido", D: 1500.5, E: new Date(Date.UTC(2026, 9, 1)), H: new Date(Date.UTC(2026, 10, 20)), I: "Em tratativa", M: "Cobrança via e-mail" });
    set(3, { A: "Transportadora Beta (teste)", B: "NF 1001", C: "Duplicada", D: "R$ 10,00", E: "05/10/2026", I: "Aguardando transportadora" });
    set(4, { A: "Transportadora Gama (teste)", B: "NF 2002", D: "1.234,56", E: "15/11/2026", I: "Status inexistente" });
  }

  const cr = wb.addWorksheet("Cronograma mensal");
  cr.addRow(["Cronograma mensal"]);
  cr.addRow(["Mês de referência:", new Date(Date.UTC(2027, 0, 1))]);
  cr.getCell("B2").numFmt = "mmm/yyyy";
  cr.addRow(["Data", "Atividade", "Tipo", "Frente", "Área / local", "Responsável", "Status"]);
  if (withData) cr.addRow([new Date(Date.UTC(2027, 0, 12)), "Inspeção de pátio (teste)", "Inspeção", "Segurança", "Pátio", null, "Previsto"]);

  const op = wb.addWorksheet("Opções da lista suspensa");
  const lists: Record<string, string[]> = {
    "Status": ["No prazo", "Atenção", "Atrasado", "Concluído"],
    "Frente": ["Segurança", "Qualidade", "Canhotos"],
    "Prioridade": ["Baixa", "Média", "Alta", "Crítica"],
    "Status transportadora": ["Aguardando transportadora", "Em tratativa", "Acordo realizado", "Escalonada", "Encerrada"],
    "Frequência": ["Diária", "Semanal", "Mensal", "Último dia do mês"],
    "Área": withData ? ["Operação", "Adm", "Pátio", "Expedição (teste)"] : ["Operação", "Adm", "Pátio"],
  };
  op.addRow(Object.keys(lists));
  const max = Math.max(...Object.values(lists).map((l) => l.length));
  for (let i = 0; i < max; i++) op.addRow(Object.values(lists).map((l) => l[i] ?? null));

  const file = join(here, withData ? "planilha-com-dados.xlsx" : "planilha-estrutura.xlsx");
  await wb.xlsx.writeFile(file);
  console.log("gerado", file);
}

build(false).then(() => build(true));
