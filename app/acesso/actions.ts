"use server";
import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { ACCESS_COOKIE, ACCESS_MAX_AGE_DAYS, createAccessToken, passwordMatches } from "@/lib/access-token";
import { enforceRateLimit } from "@/lib/server/rate-limit";
import { logEvent } from "@/lib/server/log";

export async function unlock(_: { error: string | null }, form: FormData): Promise<{ error: string | null }> {
  const password = process.env.ACCESS_PASSWORD;
  const secret = process.env.ACCESS_SECRET;
  if (!password || !secret) return { error: "Chave de acesso não configurada no servidor." };
  try {
    await enforceRateLimit("access", 10);
  } catch {
    return { error: "Muitas tentativas. Aguarde um minuto." };
  }
  if (!passwordMatches(String(form.get("password") ?? ""), password)) {
    await logEvent("warn", "access", "Tentativa de acesso com chave incorreta");
    return { error: "Chave de acesso incorreta." };
  }
  (await cookies()).set(ACCESS_COOKIE, await createAccessToken(secret), {
    httpOnly: true, secure: process.env.NODE_ENV === "production", sameSite: "lax", path: "/", maxAge: ACCESS_MAX_AGE_DAYS * 86400,
  });
  const next = String(form.get("next") ?? "");
  // "/" só redireciona para o painel; ir direto evita um redirecionamento duplo após a Server Action.
  const safe = next.startsWith("/") && !next.startsWith("//") && next !== "/" ? next : "/dashboard";
  redirect(safe);
}
