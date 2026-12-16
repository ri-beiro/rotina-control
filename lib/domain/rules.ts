/**
 * Regras de negócio puras. São a única fonte dos cálculos usados por
 * telas, dashboard, apresentações e exportações.
 */
import { diffDays, instantToISODate, isBusinessDay, isoWeekday, firstBusinessDayOfMonth, lastBusinessDayOfMonth, type ISODate } from "./dates";

// ---------------------------------------------------------------------
// Plano de ação: prazos
// ---------------------------------------------------------------------
export type ActionStatus = "aberta" | "em_andamento" | "concluida";
export type EffectiveActionStatus = ActionStatus | "atrasada";

export interface ActionDeadline {
  effectiveStatus: EffectiveActionStatus;
  isOverdue: boolean;
  daysOverdue: number | null;
  daysRemaining: number | null;
  dueSoon: boolean;
}

export function actionDeadline(
  action: { status: ActionStatus; due_date: ISODate | null },
  today: ISODate,
  dueSoonDays = 3,
): ActionDeadline {
  if (action.status === "concluida") {
    return { effectiveStatus: "concluida", isOverdue: false, daysOverdue: null, daysRemaining: null, dueSoon: false };
  }
  if (!action.due_date) {
    return { effectiveStatus: action.status, isOverdue: false, daysOverdue: null, daysRemaining: null, dueSoon: false };
  }
  const remaining = diffDays(today, action.due_date);
  if (remaining < 0) {
    return { effectiveStatus: "atrasada", isOverdue: true, daysOverdue: -remaining, daysRemaining: 0, dueSoon: false };
  }
  return {
    effectiveStatus: action.status,
    isOverdue: false,
    daysOverdue: null,
    daysRemaining: remaining,
    dueSoon: remaining <= dueSoonDays,
  };
}

// ---------------------------------------------------------------------
// Acompanhamento semanal: percentual atingido
// ---------------------------------------------------------------------
export type PercentSource = "calculado" | "manual" | "indisponivel";

export interface WeeklyPercent {
  value: number | null;
  source: PercentSource;
  reason?: string;
}

export function weeklyPercent(input: {
  measure_type: "quantitativo" | "qualitativo";
  planned: number | null;
  actual: number | null;
  manual_percent: number | null;
}): WeeklyPercent {
  if (input.measure_type === "qualitativo") {
    return input.manual_percent == null
      ? { value: null, source: "indisponivel", reason: "Tema qualitativo: informe o percentual manualmente." }
      : { value: round1(input.manual_percent), source: "manual" };
  }
  if (input.planned == null || input.actual == null) {
    if (input.manual_percent != null) return { value: round1(input.manual_percent), source: "manual" };
    return { value: null, source: "indisponivel", reason: "Previsto ou realizado não informado." };
  }
  if (input.planned === 0) {
    if (input.manual_percent != null) return { value: round1(input.manual_percent), source: "manual" };
    return { value: null, source: "indisponivel", reason: "Previsto igual a zero: percentual não se aplica." };
  }
  return { value: round1((input.actual / input.planned) * 100), source: "calculado" };
}

function round1(n: number): number {
  return Math.round(n * 10) / 10;
}

// ---------------------------------------------------------------------
// Canhotos: pendências com transportadoras
// ---------------------------------------------------------------------
export type AgingBucket = "0-30" | "31-60" | "60+";
export const AGING_LABELS: Record<AgingBucket, string> = {
  "0-30": "0–30 dias",
  "31-60": "31–60 dias",
  "60+": "Mais de 60 dias",
};

export function daysOpen(item: { opened_on: ISODate; closed_on: ISODate | null }, today: ISODate): number {
  return Math.max(0, diffDays(item.opened_on, item.closed_on ?? today));
}

export function agingBucket(days: number): AgingBucket {
  if (days <= 30) return "0-30";
  if (days <= 60) return "31-60";
  return "60+";
}

export interface ContactLike {
  contact_at: string;
  response_received: boolean;
  response_at: string | null;
}

/** Último contato = interação mais recente registrada (data local). */
export function lastContactDate(contacts: readonly ContactLike[]): ISODate | null {
  if (!contacts.length) return null;
  const latest = contacts.reduce((a, b) => (new Date(a.contact_at) >= new Date(b.contact_at) ? a : b));
  return instantToISODate(latest.contact_at);
}

/** Dias sem retorno: hoje − último contato. Nulo se encerrada ou sem contato. */
export function daysWithoutReturn(
  item: { status: string; opened_on: ISODate },
  contacts: readonly ContactLike[],
  today: ISODate,
): number | null {
  if (item.status === "encerrada") return null;
  const last = lastContactDate(contacts);
  if (!last) return null;
  return Math.max(0, diffDays(last, today));
}

/**
 * Dias para resposta: primeira resposta efetivamente recebida − abertura.
 * Contato enviado sem retorno não conta como resposta.
 */
export function daysToFirstResponse(item: { opened_on: ISODate }, contacts: readonly ContactLike[]): number | null {
  const responses = contacts
    .filter((c) => c.response_received)
    .map((c) => instantToISODate(c.response_at ?? c.contact_at))
    .sort();
  if (!responses.length) return null;
  return Math.max(0, diffDays(item.opened_on, responses[0]));
}

export function suggestCritical(
  item: { amount: number | null },
  openDays: number,
  rule: { min_days_open: number | null; min_amount: number | null },
): boolean {
  if (rule.min_days_open != null && openDays > rule.min_days_open) return true;
  if (rule.min_amount != null && item.amount != null && item.amount >= rule.min_amount) return true;
  return false;
}

// ---------------------------------------------------------------------
// Qualidade: validade de documentos
// ---------------------------------------------------------------------
export type DocumentValidity = "vigente" | "a_vencer" | "vencido" | "sem_validade";

export function documentValidity(valid_until: ISODate | null, today: ISODate, alertDays: number): DocumentValidity {
  if (!valid_until) return "sem_validade";
  const d = diffDays(today, valid_until);
  if (d < 0) return "vencido";
  if (d <= alertDays) return "a_vencer";
  return "vigente";
}

// ---------------------------------------------------------------------
// Treinamentos: aderência
// ---------------------------------------------------------------------
export function adherencePercent(planned: number | null, participants: number | null): number | null {
  if (planned == null || participants == null || planned === 0) return null;
  return round1((participants / planned) * 100);
}

// ---------------------------------------------------------------------
// Rotina diária: recorrência
// ---------------------------------------------------------------------
export type Recurrence =
  | { type: "business_days" }
  | { type: "daily" }
  | { type: "weekly"; weekdays: number[] }
  | { type: "monthly"; rule: "last_business_day" | "first_business_day" }
  | { type: "once"; date: ISODate };

export function occursOn(rec: Recurrence, date: ISODate, holidays: readonly ISODate[] = []): boolean {
  switch (rec.type) {
    case "daily":
      return true;
    case "business_days":
      return isBusinessDay(date, holidays);
    case "weekly":
      return rec.weekdays.includes(isoWeekday(date)) && isBusinessDay(date, holidays);
    case "monthly":
      return rec.rule === "last_business_day"
        ? lastBusinessDayOfMonth(date, holidays) === date
        : firstBusinessDayOfMonth(date, holidays) === date;
    case "once":
      return rec.date === date;
    default:
      return false;
  }
}

export function describeRecurrence(rec: Recurrence): string {
  const names = ["", "seg", "ter", "qua", "qui", "sex", "sáb", "dom"];
  switch (rec.type) {
    case "daily":
      return "Todos os dias";
    case "business_days":
      return "Todo dia útil";
    case "weekly":
      return `Semanal (${rec.weekdays.map((d) => names[d]).join(", ")})`;
    case "monthly":
      return rec.rule === "last_business_day" ? "Mensal: último dia útil" : "Mensal: primeiro dia útil (até dia 02)";
    case "once":
      return `Única (${rec.date})`;
  }
}

/** Percentual de execução: realizadas / (previstas − não aplicáveis). */
export function executionPercent(entries: readonly { status: string }[]): number | null {
  const applicable = entries.filter((e) => e.status !== "nao_aplicavel");
  if (!applicable.length) return null;
  return round1((applicable.filter((e) => e.status === "realizada").length / applicable.length) * 100);
}
