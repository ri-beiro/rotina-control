"use server";
import { revalidatePath } from "next/cache";
import { z } from "zod";
import { runAction, UserError } from "@/lib/server/action";
import { resetLogo, saveLogo, saveSetting, updateTheme } from "@/lib/server/settings";

const done = () => revalidatePath("/", "layout");

export async function saveSettingAction(key: string, value: unknown) {
  return runAction(`settings:${key}`, async () => { await saveSetting(key, value); done(); });
}
export async function updateThemeAction(id: string, input: unknown) {
  return runAction("settings:theme", async () => { await updateTheme(z.string().uuid().parse(id), input); done(); });
}
export async function uploadLogoAction(form: FormData) {
  return runAction("settings:logo", async () => {
    const file = form.get("logo");
    if (!(file instanceof File) || !file.size) throw new UserError("Selecione um arquivo de imagem.");
    await saveLogo(file);
    done();
  });
}
export async function resetLogoAction() {
  return runAction("settings:logo", async () => { await resetLogo(); done(); });
}
