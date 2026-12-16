import { describe, expect, it } from "vitest";
import {
  actionDeadline, weeklyPercent, daysOpen, agingBucket, daysWithoutReturn, daysToFirstResponse,
  lastContactDate, documentValidity, adherencePercent, occursOn, executionPercent, suggestCritical,
} from "@/lib/domain/rules";
import {
  todayISO, startOfWeek, isoWeek, nationalHolidays, lastBusinessDayOfMonth, firstBusinessDayOfMonth,
  isISODate, addMonths, isBusinessDay,
} from "@/lib/domain/dates";

describe("datas", () => {
  it("resolve hoje no fuso de São Paulo, não em UTC", () => {
    // 02:30 UTC de 17/12 ainda é 16/12 em São Paulo (UTC−3)
    expect(todayISO(new Date("2026-12-17T02:30:00Z"))).toBe("2026-12-16");
    expect(todayISO(new Date("2026-12-17T03:30:00Z"))).toBe("2026-12-17");
  });
  it("semana começa na segunda (21/12/2026 é segunda)", () => {
    expect(startOfWeek("2026-12-21")).toBe("2026-12-21");
    expect(startOfWeek("2026-12-27")).toBe("2026-12-21");
    expect(isoWeek("2026-12-21")).toEqual({ year: 2026, week: 52 });
    expect(isoWeek("2027-01-01")).toEqual({ year: 2026, week: 53 });
  });
  it("feriados nacionais e dias úteis", () => {
    expect(nationalHolidays(2027)).toContain("2027-03-26"); // Sexta-feira Santa 2027
    expect(isBusinessDay("2026-12-25")).toBe(false);
    expect(lastBusinessDayOfMonth("2026-12-10")).toBe("2026-12-31");
    expect(lastBusinessDayOfMonth("2027-01-10")).toBe("2027-01-29");
    expect(firstBusinessDayOfMonth("2027-01-10")).toBe("2027-01-04"); // 01 feriado, 02-03 fim de semana
    expect(lastBusinessDayOfMonth("2026-12-10", ["2026-12-31"])).toBe("2026-12-30");
  });
  it("valida datas ISO", () => {
    expect(isISODate("2026-02-30")).toBe(false);
    expect(isISODate("2026-02-28")).toBe(true);
    expect(addMonths("2027-01-31", 1)).toBe("2027-02-28");
  });
});

describe("plano de ação: atrasos", () => {
  const today = "2026-12-16";
  it("calcula atraso de ação aberta vencida", () => {
    const r = actionDeadline({ status: "aberta", due_date: "2026-12-10" }, today);
    expect(r).toMatchObject({ effectiveStatus: "atrasada", isOverdue: true, daysOverdue: 6 });
  });
  it("nunca marca ação concluída como atrasada", () => {
    const r = actionDeadline({ status: "concluida", due_date: "2026-01-01" }, today);
    expect(r.isOverdue).toBe(false);
    expect(r.effectiveStatus).toBe("concluida");
  });
  it("dias restantes e próximo do vencimento", () => {
    expect(actionDeadline({ status: "em_andamento", due_date: "2026-12-18" }, today, 3)).toMatchObject({ daysRemaining: 2, dueSoon: true });
    expect(actionDeadline({ status: "aberta", due_date: "2026-12-30" }, today, 3)).toMatchObject({ daysRemaining: 14, dueSoon: false });
    expect(actionDeadline({ status: "aberta", due_date: today }, today)).toMatchObject({ isOverdue: false, daysRemaining: 0, dueSoon: true });
  });
  it("sem prazo não é atrasada", () => {
    expect(actionDeadline({ status: "aberta", due_date: null }, today).isOverdue).toBe(false);
  });
});

describe("semanal: percentual", () => {
  it("realizado / previsto × 100", () => {
    expect(weeklyPercent({ measure_type: "quantitativo", planned: 4, actual: 3, manual_percent: null })).toEqual({ value: 75, source: "calculado" });
  });
  it("trata divisão por zero sem inventar resultado", () => {
    expect(weeklyPercent({ measure_type: "quantitativo", planned: 0, actual: 2, manual_percent: null }).value).toBeNull();
  });
  it("não calcula com campo vazio (vazio não é zero)", () => {
    expect(weeklyPercent({ measure_type: "quantitativo", planned: 5, actual: null, manual_percent: null }).value).toBeNull();
  });
  it("tema qualitativo só aceita percentual manual", () => {
    expect(weeklyPercent({ measure_type: "qualitativo", planned: 5, actual: 5, manual_percent: null }).value).toBeNull();
    expect(weeklyPercent({ measure_type: "qualitativo", planned: null, actual: null, manual_percent: 80 })).toEqual({ value: 80, source: "manual" });
  });
});

describe("canhotos", () => {
  const today = "2026-12-16";
  it("dias em aberto usam a data de encerramento quando houver", () => {
    expect(daysOpen({ opened_on: "2026-11-16", closed_on: null }, today)).toBe(30);
    expect(daysOpen({ opened_on: "2026-11-16", closed_on: "2026-11-26" }, today)).toBe(10);
  });
  it("aging por faixa", () => {
    expect(agingBucket(0)).toBe("0-30");
    expect(agingBucket(30)).toBe("0-30");
    expect(agingBucket(31)).toBe("31-60");
    expect(agingBucket(60)).toBe("31-60");
    expect(agingBucket(61)).toBe("60+");
  });
  const contacts = [
    { contact_at: "2026-12-01T13:00:00Z", response_received: false, response_at: null },
    { contact_at: "2026-12-05T13:00:00Z", response_received: true, response_at: "2026-12-07T15:00:00Z" },
    { contact_at: "2026-12-09T13:00:00Z", response_received: false, response_at: null },
  ];
  it("último contato é a interação mais recente", () => {
    expect(lastContactDate(contacts)).toBe("2026-12-09");
  });
  it("dias sem retorno = hoje − último contato; nulo se encerrada", () => {
    expect(daysWithoutReturn({ status: "em_tratativa", opened_on: "2026-11-30" }, contacts, today)).toBe(7);
    expect(daysWithoutReturn({ status: "encerrada", opened_on: "2026-11-30" }, contacts, today)).toBeNull();
    expect(daysWithoutReturn({ status: "em_tratativa", opened_on: "2026-11-30" }, [], today)).toBeNull();
  });
  it("tempo de resposta considera a primeira resposta recebida, não o contato enviado", () => {
    expect(daysToFirstResponse({ opened_on: "2026-11-30" }, contacts)).toBe(7);
    expect(daysToFirstResponse({ opened_on: "2026-11-30" }, [contacts[0]])).toBeNull();
  });
  it("sugestão de crítica", () => {
    expect(suggestCritical({ amount: 100 }, 61, { min_days_open: 60, min_amount: null })).toBe(true);
    expect(suggestCritical({ amount: 100 }, 10, { min_days_open: 60, min_amount: 5000 })).toBe(false);
  });
});

describe("qualidade e treinamentos", () => {
  it("validade de documentos", () => {
    expect(documentValidity("2026-12-10", "2026-12-16", 30)).toBe("vencido");
    expect(documentValidity("2027-01-10", "2026-12-16", 30)).toBe("a_vencer");
    expect(documentValidity("2027-06-10", "2026-12-16", 30)).toBe("vigente");
    expect(documentValidity(null, "2026-12-16", 30)).toBe("sem_validade");
  });
  it("aderência", () => {
    expect(adherencePercent(20, 18)).toBe(90);
    expect(adherencePercent(0, 3)).toBeNull();
    expect(adherencePercent(null, 3)).toBeNull();
  });
});

describe("rotina: recorrência", () => {
  it("dias úteis, semanal e mensal", () => {
    expect(occursOn({ type: "business_days" }, "2026-12-19")).toBe(false); // sábado
    expect(occursOn({ type: "weekly", weekdays: [1] }, "2026-12-21")).toBe(true);
    expect(occursOn({ type: "weekly", weekdays: [1] }, "2026-12-22")).toBe(false);
    expect(occursOn({ type: "monthly", rule: "last_business_day" }, "2026-12-31")).toBe(true);
    expect(occursOn({ type: "monthly", rule: "first_business_day" }, "2027-01-04")).toBe(true);
  });
  it("percentual de execução ignora não aplicáveis", () => {
    expect(executionPercent([{ status: "realizada" }, { status: "pendente" }, { status: "nao_aplicavel" }])).toBe(50);
    expect(executionPercent([])).toBeNull();
  });
});
