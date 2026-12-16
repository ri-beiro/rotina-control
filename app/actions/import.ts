"use server";
import { revalidatePath } from "next/cache";
import { z } from "zod";
import { runAction, UserError } from "@/lib/server/action";
import { enforceRateLimit } from "@/lib/server/rate-limit";
import { analyzeStoredUpload, cancelRun, prepareImportUpload, confirmRun, runRows, suggestFor, undoRun, updateSheetPlan } from "@/lib/server/importer/run";
import type { TargetKey } from "@/lib/server/importer/targets";

const uuid = z.string().uuid();
const refresh = () => revalidatePath("/importacao");

const fileSchema = z.object({ fileName: z.string().trim().min(1).max(200), size: z.number().int().nonnegative() });

/** Cria o link assinado para enviar a planilha direto ao armazenamento. */
export async function prepareImportUploadAction(input: unknown) {
  return runAction("import:prepare", async () => {
    await enforceRateLimit("import", 10);
    const f = fileSchema.parse(input);
    return prepareImportUpload(f.fileName, f.size);
  });
}

/** Analisa a planilha já enviada (nada é gravado nos dados operacionais). */
export async function analyzeImportAction(input: unknown) {
  return runAction("import:analyze", async () => {
    const f = z.object({ runId: uuid, fileName: z.string().trim().min(1).max(200) }).parse(input);
    const r = await analyzeStoredUpload(f.runId, f.fileName);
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
