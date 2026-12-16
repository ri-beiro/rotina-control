"use server";
import { revalidatePath } from "next/cache";
import { z } from "zod";
import { runAction } from "@/lib/server/action";
import { addComment, addSubtask, deleteSubtask, getActionFull, rescheduleAction, setActionStatus, updateSubtask } from "@/lib/server/action-plan";

const uuid = z.string().uuid();
const done = () => revalidatePath("/", "layout");

export async function actionFullAction(id: string) {
  return runAction("action:detail", async () => JSON.parse(JSON.stringify(await getActionFull(uuid.parse(id)))), { rateLimit: false });
}
export async function addSubtaskAction(actionId: string, input: unknown) {
  return runAction("action:subtask", async () => { const r = await addSubtask(uuid.parse(actionId), input); done(); return r; });
}
export async function updateSubtaskAction(id: string, patch: { done?: boolean; title?: string; due_date?: string | null }) {
  return runAction("action:subtask", async () => { await updateSubtask(uuid.parse(id), patch); done(); });
}
export async function deleteSubtaskAction(id: string) {
  return runAction("action:subtask", async () => { await deleteSubtask(uuid.parse(id)); done(); });
}
export async function addCommentAction(actionId: string, body: string, kind: "comentario" | "atualizacao" = "comentario") {
  return runAction("action:comment", async () => { await addComment(uuid.parse(actionId), body, kind); done(); });
}
export async function setActionStatusAction(id: string, status: string, completionNotes?: string | null) {
  return runAction("action:status", async () => { await setActionStatus(uuid.parse(id), status, completionNotes); done(); });
}
export async function rescheduleActionAction(id: string, newDate: string, reason: string) {
  return runAction("action:reschedule", async () => { await rescheduleAction(uuid.parse(id), newDate, reason); done(); });
}
