"use server";
import { revalidatePath } from "next/cache";
import { z } from "zod";
import { runAction } from "@/lib/server/action";
import { getRecord, saveRecord, setDeleted, type SaveOptions } from "@/lib/server/resources";
import { evidenceForRecord } from "@/lib/server/evidence";
import { sql } from "@/lib/server/db";
import { getResource, type EvidenceFk } from "@/lib/resources/registry";

const id = z.string().uuid();

export async function saveRecordAction(key: string, recordId: string | null, values: Record<string, unknown>, opts: SaveOptions = {}) {
  return runAction(`save:${key}`, async () => {
    if (recordId) id.parse(recordId);
    if (opts.originId) id.parse(opts.originId);
    const res = await saveRecord(key, recordId, values, opts);
    revalidatePath("/", "layout");
    return res;
  });
}

export async function deleteRecordAction(key: string, recordId: string, deleted = true) {
  return runAction(`delete:${key}`, async () => {
    await setDeleted(key, id.parse(recordId), deleted);
    revalidatePath("/", "layout");
  });
}

export async function getRecordDetailAction(key: string, recordId: string) {
  return runAction(`detail:${key}`, async () => {
    const r = getResource(key);
    const rid = id.parse(recordId);
    const record = await getRecord(key, rid);
    if (!record) throw new Error("Registro não encontrado.");
    const s = sql();
    const [evidence, actions, history] = await Promise.all([
      r.evidenceFk ? evidenceForRecord(r.evidenceFk as EvidenceFk, rid) : Promise.resolve([]),
      r.actionOrigin
        ? s`select id, code, title, status, due_date, owner_name, priority from action_plans
             where ${s(r.actionOrigin.fk)} = ${rid} and deleted_at is null order by opened_on desc`
        : Promise.resolve([]),
      s`select id, at, actor, change_kind, changed_fields, old_data, new_data from audit_logs
         where table_name = ${r.table} and record_id = ${rid} order by at desc limit 60`,
    ]);
    return JSON.parse(JSON.stringify({ record, evidence, actions, history }));
  }, { rateLimit: false });
}
