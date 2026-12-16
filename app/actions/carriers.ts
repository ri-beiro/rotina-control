"use server";
import { revalidatePath } from "next/cache";
import { z } from "zod";
import { runAction } from "@/lib/server/action";
import { deleteContact, pendingDetail, saveContact, setPendingStatus } from "@/lib/server/carriers";

const uuid = z.string().uuid();
const done = () => revalidatePath("/", "layout");

export async function pendingDetailAction(id: string) {
  return runAction("carriers:detail", async () => JSON.parse(JSON.stringify(await pendingDetail(uuid.parse(id)))), { rateLimit: false });
}
export async function saveContactAction(pendingId: string, contactId: string | null, input: unknown) {
  return runAction("carriers:contact", async () => {
    const r = await saveContact(uuid.parse(pendingId), contactId ? uuid.parse(contactId) : null, input);
    done();
    return r;
  });
}
export async function deleteContactAction(id: string) {
  return runAction("carriers:contact-delete", async () => { await deleteContact(uuid.parse(id)); done(); });
}
export async function setPendingStatusAction(id: string, status: string) {
  return runAction("carriers:status", async () => { await setPendingStatus(uuid.parse(id), status); done(); });
}
