"use server";
import { revalidatePath } from "next/cache";
import { z } from "zod";
import { runAction, UserError } from "@/lib/server/action";
import { enforceRateLimit } from "@/lib/server/rate-limit";
import { analyzeUpload, cancelRun, confirmRun, runRows, suggestFor, undoRun, updateSheetPlan } from "@/lib/server/importer/run";
import type { TargetKey } from "@/lib/server/importer/targets";

const uuid = z.string().uuid();
const refresh = () => revalidatePath("/importacao");

export async function analyzeImportAction(form: FormData) {
  return runAction("import:analyze", async () => {
    await enforceRateLimit("import", 10);
    const file = form.get("arquivo");
    if (!(file instanceof File)) throw new UserError("Selecione o arquivo XLSX.");
    const r = await analyzeUpload(file);
    refresh();
    return r;
  });
}
export async function updateSheetPlanAction(runId: string, input: unknown) {
  return runAction("import:review", async () => { await updateSheetPlan(uuid.parse(runId), input); refresh(); });
}
export async function suggestMappingAction(runId: string, sheet: string, target: string) {
  return runAction("import:suggest", async () => suggestFor(uuid.parse(runId), sheet, target as TargetKey), { rateLimit: false });
}
export async function importRowsAction(runId: string, f: { sheet?: string; outcome?: string; page?: number }) {
  return runAction("import:rows", async () => JSON.parse(JSON.stringify(await runRows(uuid.parse(runId), f))), { rateLimit: false });
}
export async function confirmImportAction(runId: string, confirmed: boolean) {
  return runAction("import:confirm", async () => {
    if (confirmed !== true) throw new UserError("Confirme explicitamente a importação.");
    const r = await confirmRun(uuid.parse(runId));
    revalidatePath("/", "layout");
    return r;
  });
}
export async function cancelImportAction(runId: string) {
  return runAction("import:cancel", async () => { await cancelRun(uuid.parse(runId)); refresh(); });
}
export async function undoImportAction(runId: string) {
  return runAction("import:undo", async () => {
    const r = await undoRun(uuid.parse(runId));
    revalidatePath("/", "layout");
    return r;
  });
}
