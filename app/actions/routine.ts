"use server";
import { revalidatePath } from "next/cache";
import { z } from "zod";
import { runAction } from "@/lib/server/action";
import { deactivateTemplate, rescheduleEntry, saveTemplate, updateEntry } from "@/lib/server/routine";

const uuid = z.string().uuid();

export async function updateRoutineEntryAction(id: string, patch: Parameters<typeof updateEntry>[1]) {
  return runAction("routine:update", async () => {
    await updateEntry(uuid.parse(id), patch);
    revalidatePath("/", "layout");
  });
}

export async function rescheduleRoutineEntryAction(id: string, toDate: string, notes?: string | null) {
  return runAction("routine:reschedule", async () => {
    const r = await rescheduleEntry(uuid.parse(id), toDate, notes);
    revalidatePath("/", "layout");
    return r;
  });
}

export async function saveRoutineTemplateAction(id: string | null, input: unknown) {
  return runAction("routine:template", async () => {
    const r = await saveTemplate(id ? uuid.parse(id) : null, input);
    revalidatePath("/", "layout");
    return r;
  });
}

export async function deactivateRoutineTemplateAction(id: string) {
  return runAction("routine:template-off", async () => {
    await deactivateTemplate(uuid.parse(id));
    revalidatePath("/", "layout");
  });
}
