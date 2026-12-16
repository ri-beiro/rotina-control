import "server-only";
import { z } from "zod";
import { sql, tx } from "./db";
import { UserError } from "./action";
import { enrichPending, loadPending } from "./indicators";
import { evidenceForRecord } from "./evidence";
import { loadLookups } from "./lookups";
import { suggestCritical } from "@/lib/domain/rules";
import { todayISO } from "@/lib/domain/dates";

export async function pendingFull() {
  const today = todayISO();
  const { criticalRule } = await loadLookups();
  const s = sql();
  const [items, nextSteps] = await Promise.all([
    loadPending(),
    s`select distinct on (pending_item_id) pending_item_id, next_step, channel
        from carrier_contacts order by pending_item_id, contact_at desc`,
  ]);
  const next = new Map(nextSteps.map((n) => [n.pending_item_id as string, n]));
  return enrichPending(items, today).map((i) => ({
    ...i,
    contacts_count: i.contacts.length,
    contacts: undefined,
    suggested_critical: i.status !== "encerrada" && suggestCritical(i, i.days_open, criticalRule),
    next_step: (next.get(i.id)?.next_step as string | null) ?? null,
    last_channel: (next.get(i.id)?.channel as string | null) ?? null,
  }));
}
export type PendingFull = Awaited<ReturnType<typeof pendingFull>>[number];

export async function pendingDetail(id: string) {
  const s = sql();
  const all = await pendingFull();
  const item = all.find((i) => i.id === id);
  if (!item) {
    const [deleted] = await s`select id from carrier_pending_items where id = ${id}`;
    throw new UserError(deleted ? "Pendência excluída. Restaure-a em Histórico." : "Pendência não encontrada.");
  }
  const [contacts, evidence, actions, history] = await Promise.all([
    s`select id, contact_at, channel, description, response_received, response_at, response_summary, next_step
        from carrier_contacts where pending_item_id = ${id} order by contact_at desc`,
    evidenceForRecord("carrier_pending_item_id", id),
    s`select id, code, title, status, due_date, owner_name from action_plans where origin_pending_item_id = ${id} and deleted_at is null order by opened_on desc`,
    s`select id, at, actor, change_kind, changed_fields, old_data, new_data, table_name from audit_logs
       where (table_name = 'carrier_pending_items' and record_id = ${id})
          or (table_name = 'carrier_contacts' and (new_data->>'pending_item_id' = ${id} or old_data->>'pending_item_id' = ${id}))
       order by at desc limit 80`,
  ]);
  return { item, contacts, evidence, actions, history };
}

const instant = z.string().min(10).refine((v) => !Number.isNaN(Date.parse(v)), "Data/hora inválida.");
const contactSchema = z.object({
  contact_at: instant,
  channel: z.string().trim().min(1, "Informe o canal.").max(60),
  description: z.string().trim().min(1, "Descreva o contato.").max(4000),
  response_received: z.boolean().default(false),
  response_at: instant.nullable().optional(),
  response_summary: z.string().trim().max(4000).nullable().optional(),
  next_step: z.string().trim().max(2000).nullable().optional(),
}).superRefine((v, ctx) => {
  if (!v.response_received && (v.response_at || v.response_summary)) {
    ctx.addIssue({ code: "custom", path: ["response_received"], message: "Marque \"resposta recebida\" para registrar a resposta." });
  }
  if (v.response_at && Date.parse(v.response_at) < Date.parse(v.contact_at)) {
    ctx.addIssue({ code: "custom", path: ["response_at"], message: "A resposta não pode ser anterior ao contato." });
  }
  if (Date.parse(v.contact_at) > Date.now() + 5 * 60_000) {
    ctx.addIssue({ code: "custom", path: ["contact_at"], message: "O contato não pode estar no futuro." });
  }
});

function normalize(v: z.infer<typeof contactSchema>) {
  return {
    ...v,
    response_at: v.response_received ? v.response_at ?? null : null,
    response_summary: v.response_summary || null,
    next_step: v.next_step || null,
  };
}

export async function saveContact(pendingId: string, contactId: string | null, input: unknown) {
  const v = normalize(contactSchema.parse(input));
  return tx(async (t) => {
    const [p] = await t`select id, status, opened_on, deleted_at from carrier_pending_items where id = ${pendingId} for update`;
    if (!p || p.deleted_at) throw new UserError("Pendência não encontrada.");
    if (v.contact_at.slice(0, 10) < String(p.opened_on)) throw new UserError("O contato não pode ser anterior à abertura da pendência.");
    const cols = Object.keys(v) as (keyof typeof v)[];
    if (contactId) {
      const r = await t`update carrier_contacts set ${t(v, cols)} where id = ${contactId} and pending_item_id = ${pendingId} returning id`;
      if (!r.length) throw new UserError("Contato não encontrado.");
      return { id: contactId };
    }
    const [row] = await t`insert into carrier_contacts ${t({ ...v, pending_item_id: pendingId })} returning id`;
    return { id: row.id as string };
  });
}

export async function deleteContact(contactId: string) {
  return tx(async (t) => {
    const r = await t`delete from carrier_contacts where id = ${contactId} returning id`;
    if (!r.length) throw new UserError("Contato não encontrado.");
  });
}

export async function setPendingStatus(id: string, status: unknown) {
  const st = z.enum(["aguardando_transportadora", "em_tratativa", "acordo_realizado", "escalonada", "encerrada"]).parse(status);
  return tx(async (t) => {
    const r = await t`update carrier_pending_items set status = ${st}, closed_on = ${st === "encerrada" ? todayISO() : null}
                       where id = ${id} and deleted_at is null returning id`;
    if (!r.length) throw new UserError("Pendência não encontrada.");
  });
}

export async function carrierSummary() {
  const items = await pendingFull();
  const s = sql();
  const carriers = await s`select id, name, contact_name, contact_info from carriers where deleted_at is null order by name`;
  return carriers.map((c) => {
    const mine = items.filter((i) => i.carrier_id === c.id);
    const open = mine.filter((i) => i.status !== "encerrada");
    const lastContact = mine.map((i) => i.last_contact_at).filter(Boolean).sort().at(-1) ?? null;
    return {
      id: c.id as string, name: c.name as string, contact_name: c.contact_name as string | null, contact_info: c.contact_info as string | null,
      total: mine.length, open: open.length, critical: open.filter((i) => i.is_critical).length,
      amount: open.reduce((a, b) => a + (b.amount ?? 0), 0), over60: open.filter((i) => i.aging === "60+").length,
      maxNoReturn: Math.max(-1, ...open.map((i) => i.days_without_return ?? -1)),
      lastContact,
    };
  });
}
