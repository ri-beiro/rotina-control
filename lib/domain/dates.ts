/**
 * Datas de calendário são tratadas como strings ISO "AAAA-MM-DD" para
 * evitar deslocamentos de fuso. "Hoje" é sempre resolvido em America/Sao_Paulo.
 */
export const APP_TIMEZONE = "America/Sao_Paulo";

export type ISODate = string;

const ISO_RE = /^\d{4}-\d{2}-\d{2}$/;

export function isISODate(value: unknown): value is ISODate {
  if (typeof value !== "string" || !ISO_RE.test(value)) return false;
  const d = toUTC(value);
  return !Number.isNaN(d.getTime()) && fromUTC(d) === value;
}

function toUTC(iso: ISODate): Date {
  const [y, m, d] = iso.split("-").map(Number);
  return new Date(Date.UTC(y, m - 1, d));
}

function fromUTC(d: Date): ISODate {
  return d.toISOString().slice(0, 10);
}

/** Data de hoje no fuso da operação. */
export function todayISO(now: Date = new Date(), timeZone = APP_TIMEZONE): ISODate {
  const parts = new Intl.DateTimeFormat("en-CA", {
    timeZone,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).formatToParts(now);
  const get = (t: string) => parts.find((p) => p.type === t)!.value;
  return `${get("year")}-${get("month")}-${get("day")}`;
}

/** Converte um instante (timestamptz) para a data local da operação. */
export function instantToISODate(instant: Date | string, timeZone = APP_TIMEZONE): ISODate {
  return todayISO(typeof instant === "string" ? new Date(instant) : instant, timeZone);
}

export function addDays(iso: ISODate, days: number): ISODate {
  const d = toUTC(iso);
  d.setUTCDate(d.getUTCDate() + days);
  return fromUTC(d);
}

/** Diferença em dias de calendário: b − a. */
export function diffDays(a: ISODate, b: ISODate): number {
  return Math.round((toUTC(b).getTime() - toUTC(a).getTime()) / 86_400_000);
}

/** Dia ISO da semana: 1 = segunda ... 7 = domingo. */
export function isoWeekday(iso: ISODate): number {
  const wd = toUTC(iso).getUTCDay();
  return wd === 0 ? 7 : wd;
}

export function startOfWeek(iso: ISODate): ISODate {
  return addDays(iso, 1 - isoWeekday(iso));
}

export function endOfWeek(iso: ISODate): ISODate {
  return addDays(startOfWeek(iso), 6);
}

export function startOfMonth(iso: ISODate): ISODate {
  return `${iso.slice(0, 7)}-01`;
}

export function endOfMonth(iso: ISODate): ISODate {
  const [y, m] = iso.split("-").map(Number);
  return fromUTC(new Date(Date.UTC(y, m, 0)));
}

export function addMonths(iso: ISODate, months: number): ISODate {
  const [y, m, d] = iso.split("-").map(Number);
  const target = new Date(Date.UTC(y, m - 1 + months, 1));
  const last = new Date(Date.UTC(target.getUTCFullYear(), target.getUTCMonth() + 1, 0)).getUTCDate();
  target.setUTCDate(Math.min(d, last));
  return fromUTC(target);
}

/** Semana ISO (ano e número). */
export function isoWeek(iso: ISODate): { year: number; week: number } {
  const thursday = addDays(startOfWeek(iso), 3);
  const year = Number(thursday.slice(0, 4));
  const jan4 = `${year}-01-04`;
  const week = Math.floor(diffDays(startOfWeek(jan4), thursday) / 7) + 1;
  return { year, week };
}

export function eachDay(from: ISODate, to: ISODate): ISODate[] {
  const out: ISODate[] = [];
  for (let d = from; d <= to; d = addDays(d, 1)) out.push(d);
  return out;
}

/** Domingo de Páscoa (algoritmo de Meeus/Jones/Butcher). */
export function easterSunday(year: number): ISODate {
  const a = year % 19;
  const b = Math.floor(year / 100);
  const c = year % 100;
  const d = Math.floor(b / 4);
  const e = b % 4;
  const f = Math.floor((b + 8) / 25);
  const g = Math.floor((b - f + 1) / 3);
  const h = (19 * a + b - d - g + 15) % 30;
  const i = Math.floor(c / 4);
  const k = c % 4;
  const l = (32 + 2 * e + 2 * i - h - k) % 7;
  const m = Math.floor((a + 11 * h + 22 * l) / 451);
  const month = Math.floor((h + l - 7 * m + 114) / 31);
  const day = ((h + l - 7 * m + 114) % 31) + 1;
  return `${year}-${String(month).padStart(2, "0")}-${String(day).padStart(2, "0")}`;
}

/** Feriados nacionais (Lei 662/1949, 6.802/1980, 14.759/2023) + Sexta-feira Santa. */
export function nationalHolidays(year: number): ISODate[] {
  const fixed = ["01-01", "04-21", "05-01", "09-07", "10-12", "11-02", "11-15", "11-20", "12-25"];
  return [...fixed.map((md) => `${year}-${md}`), addDays(easterSunday(year), -2)].sort();
}

export function isBusinessDay(iso: ISODate, extraHolidays: readonly ISODate[] = []): boolean {
  if (isoWeekday(iso) > 5) return false;
  const year = Number(iso.slice(0, 4));
  return !nationalHolidays(year).includes(iso) && !extraHolidays.includes(iso);
}

export function lastBusinessDayOfMonth(iso: ISODate, extraHolidays: readonly ISODate[] = []): ISODate {
  let d = endOfMonth(iso);
  while (!isBusinessDay(d, extraHolidays)) d = addDays(d, -1);
  return d;
}

export function firstBusinessDayOfMonth(iso: ISODate, extraHolidays: readonly ISODate[] = []): ISODate {
  let d = startOfMonth(iso);
  while (!isBusinessDay(d, extraHolidays)) d = addDays(d, 1);
  return d;
}

const WEEKDAYS_PT = ["segunda-feira", "terça-feira", "quarta-feira", "quinta-feira", "sexta-feira", "sábado", "domingo"];
const MONTHS_PT = ["janeiro", "fevereiro", "março", "abril", "maio", "junho", "julho", "agosto", "setembro", "outubro", "novembro", "dezembro"];

export function weekdayName(iso: ISODate): string {
  return WEEKDAYS_PT[isoWeekday(iso) - 1];
}

export function monthName(iso: ISODate): string {
  return MONTHS_PT[Number(iso.slice(5, 7)) - 1];
}

export function formatDateBR(iso: ISODate | null | undefined): string {
  if (!iso) return "—";
  const [y, m, d] = iso.slice(0, 10).split("-");
  return `${d}/${m}/${y}`;
}

export function formatMonthBR(iso: ISODate): string {
  const name = monthName(iso);
  return `${name.charAt(0).toUpperCase()}${name.slice(1)}/${iso.slice(0, 4)}`;
}

export function formatDateTimeBR(instant: string | Date | null | undefined): string {
  if (!instant) return "—";
  return new Intl.DateTimeFormat("pt-BR", {
    timeZone: APP_TIMEZONE,
    day: "2-digit",
    month: "2-digit",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  }).format(typeof instant === "string" ? new Date(instant) : instant);
}

export function formatWeekRange(weekStart: ISODate): string {
  return `${formatDateBR(weekStart)} a ${formatDateBR(addDays(weekStart, 6))}`;
}
