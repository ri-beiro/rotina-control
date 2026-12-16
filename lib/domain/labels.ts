/** Rótulos em português e tons semânticos para os valores armazenados. */
export type Tone = "neutral" | "info" | "success" | "warning" | "danger" | "brand";

export interface Option<T extends string = string> {
  value: T;
  label: string;
  tone?: Tone;
}

export const FRONTS = [
  { value: "seguranca", label: "Segurança" },
  { value: "qualidade", label: "Qualidade" },
  { value: "canhotos", label: "Canhotos" },
] as const satisfies readonly Option[];
export type FrontCode = (typeof FRONTS)[number]["value"];

export const WEEKLY_STATUS: Option[] = [
  { value: "no_prazo", label: "No prazo", tone: "info" },
  { value: "atencao", label: "Atenção", tone: "warning" },
  { value: "atrasado", label: "Atrasado", tone: "danger" },
  { value: "concluido", label: "Concluído", tone: "success" },
];

export const ACTION_STATUS: Option[] = [
  { value: "aberta", label: "Aberta", tone: "info" },
  { value: "em_andamento", label: "Em andamento", tone: "brand" },
  { value: "concluida", label: "Concluída", tone: "success" },
];
export const ACTION_EFFECTIVE_STATUS: Option[] = [
  ...ACTION_STATUS.slice(0, 2),
  { value: "atrasada", label: "Atrasada", tone: "danger" },
  ACTION_STATUS[2],
];

export const ACTION_PRIORITY: Option[] = [
  { value: "baixa", label: "Baixa", tone: "neutral" },
  { value: "media", label: "Média", tone: "info" },
  { value: "alta", label: "Alta", tone: "warning" },
  { value: "critica", label: "Crítica", tone: "danger" },
];

export const ACTION_ORIGIN: Option[] = [
  { value: "manual", label: "Manual" },
  { value: "tema_semanal", label: "Tema semanal" },
  { value: "rotina_diaria", label: "Rotina diária" },
  { value: "inspecao_seguranca", label: "Inspeção de segurança" },
  { value: "inspecao_qualidade", label: "Inspeção de qualidade" },
  { value: "nao_conformidade", label: "Não conformidade" },
  { value: "pendencia_critica", label: "Pendência crítica" },
  { value: "ocorrencia", label: "Ocorrência / investigação" },
  { value: "cronograma", label: "Cronograma" },
  { value: "observacao_sphera", label: "Observação Sphera" },
  { value: "defeito_tecnico", label: "Defeito técnico" },
  { value: "atividade", label: "Atividade (DDS, campanha, reunião)" },
];

export const ROUTINE_STATUS: Option[] = [
  { value: "pendente", label: "Pendente", tone: "neutral" },
  { value: "realizada", label: "Realizada", tone: "success" },
  { value: "reprogramada", label: "Reprogramada", tone: "warning" },
  { value: "nao_aplicavel", label: "Não aplicável", tone: "neutral" },
];

export const INVESTIGATION_STATUS: Option[] = [
  { value: "aberta", label: "Aberta", tone: "info" },
  { value: "em_andamento", label: "Em andamento", tone: "brand" },
  { value: "concluida", label: "Concluída", tone: "success" },
];

export const GENERIC_STATUS: Option[] = [
  { value: "aberto", label: "Aberto", tone: "info" },
  { value: "em_andamento", label: "Em andamento", tone: "brand" },
  { value: "concluido", label: "Concluído", tone: "success" },
  { value: "cancelado", label: "Cancelado", tone: "neutral" },
];

export const CARRIER_STATUS: Option[] = [
  { value: "aguardando_transportadora", label: "Aguardando transportadora", tone: "warning" },
  { value: "em_tratativa", label: "Em tratativa", tone: "brand" },
  { value: "acordo_realizado", label: "Acordo realizado", tone: "info" },
  { value: "escalonada", label: "Escalonada", tone: "danger" },
  { value: "encerrada", label: "Encerrada", tone: "success" },
];

export const SCHEDULE_TYPE: Option[] = [
  { value: "inspecao", label: "Inspeção" },
  { value: "treinamento", label: "Treinamento" },
  { value: "campanha", label: "Campanha" },
  { value: "reuniao_recorrente", label: "Reunião recorrente" },
  { value: "outra", label: "Outra" },
];

export const SCHEDULE_STATUS: Option[] = [
  { value: "previsto", label: "Previsto", tone: "info" },
  { value: "realizado", label: "Realizado", tone: "success" },
  { value: "reprogramado", label: "Reprogramado", tone: "warning" },
  { value: "cancelado", label: "Cancelado", tone: "neutral" },
];

export const ACTIVITY_KINDS: (Option & { front: FrontCode })[] = [
  { value: "dds", label: "DDS", front: "seguranca" },
  { value: "road_safety", label: "Road Safety", front: "seguranca" },
  { value: "campanha_seguranca", label: "Campanha de Segurança", front: "seguranca" },
  { value: "reuniao_seguranca", label: "Reunião de Segurança", front: "seguranca" },
  { value: "ativacao_qualidade", label: "Ativação de Qualidade", front: "qualidade" },
  { value: "reuniao_qualidade", label: "Reunião de Qualidade", front: "qualidade" },
  { value: "reuniao_transportadora", label: "Reunião com Transportadoras", front: "canhotos" },
];

export const EVIDENCE_TYPES: Option[] = [
  { value: "fotografia", label: "Fotografia" },
  { value: "pdf", label: "PDF" },
  { value: "planilha", label: "Excel" },
  { value: "documento", label: "Word" },
  { value: "apresentacao", label: "PowerPoint" },
  { value: "link", label: "Link externo" },
  { value: "outro", label: "Outro" },
];

export const ALBUM_KINDS: Option[] = [
  { value: "inspecao", label: "Inspeção" },
  { value: "treinamento", label: "Treinamento" },
  { value: "campanha", label: "Campanha" },
  { value: "semana", label: "Semana" },
  { value: "tema", label: "Tema" },
  { value: "frente", label: "Frente" },
  { value: "reuniao", label: "Reunião" },
  { value: "outro", label: "Outro" },
];

export const DOCUMENT_VALIDITY: Option[] = [
  { value: "vigente", label: "Vigente", tone: "success" },
  { value: "a_vencer", label: "A vencer", tone: "warning" },
  { value: "vencido", label: "Vencido", tone: "danger" },
  { value: "sem_validade", label: "Sem validade", tone: "neutral" },
];

export const SEVERITY: Option[] = [
  { value: "baixa", label: "Baixa", tone: "neutral" },
  { value: "media", label: "Média", tone: "info" },
  { value: "alta", label: "Alta", tone: "warning" },
  { value: "critica", label: "Crítica", tone: "danger" },
];

export const AUDIT_KINDS: Option[] = [
  { value: "criacao", label: "Criação" },
  { value: "edicao", label: "Edição" },
  { value: "exclusao", label: "Exclusão" },
  { value: "restauracao", label: "Restauração" },
  { value: "alteracao_status", label: "Alteração de status" },
  { value: "alteracao_prazo", label: "Alteração de prazo" },
  { value: "alteracao_responsavel", label: "Mudança de responsável" },
  { value: "conclusao", label: "Conclusão" },
  { value: "upload_evidencia", label: "Upload de evidência" },
  { value: "vinculo_evidencia", label: "Evidência vinculada" },
  { value: "desvinculo_evidencia", label: "Evidência desvinculada" },
  { value: "vinculo_album", label: "Adicionada a álbum" },
  { value: "desvinculo_album", label: "Removida de álbum" },
];

export function labelOf(options: readonly Option[], value: string | null | undefined): string {
  if (value == null) return "—";
  return options.find((o) => o.value === value)?.label ?? value;
}

export function toneOf(options: readonly Option[], value: string | null | undefined): Tone {
  return options.find((o) => o.value === value)?.tone ?? "neutral";
}

export function frontLabel(code: string | null | undefined): string {
  return labelOf(FRONTS, code);
}

export function formatBRL(value: number | null | undefined): string {
  if (value == null) return "—";
  return new Intl.NumberFormat("pt-BR", { style: "currency", currency: "BRL" }).format(value);
}

export function formatNumber(value: number | null | undefined, digits = 0): string {
  if (value == null) return "—";
  return new Intl.NumberFormat("pt-BR", { maximumFractionDigits: digits, minimumFractionDigits: 0 }).format(value);
}

export function formatPercent(value: number | null | undefined): string {
  if (value == null) return "—";
  return `${formatNumber(value, 1)}%`;
}
