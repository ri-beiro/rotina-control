import "server-only";
import { ZodError } from "zod";
import { logEvent } from "./log";
import { enforceRateLimit, RateLimitError } from "./rate-limit";

export type ActionResult<T = void> =
  | { ok: true; data: T; message?: string }
  | { ok: false; error: string; fieldErrors?: Record<string, string[]> };

export class UserError extends Error {}

interface PgLikeError {
  code?: string;
  message?: string;
  constraint_name?: string;
  detail?: string;
}

export function translateError(e: unknown): { error: string; fieldErrors?: Record<string, string[]>; expected: boolean } {
  if (e instanceof UserError) return { error: e.message, expected: true };
  if (e instanceof RateLimitError) return { error: e.message, expected: true };
  if (e instanceof ZodError) {
    const fieldErrors: Record<string, string[]> = {};
    for (const issue of e.issues) {
      const k = issue.path.join(".") || "_";
      (fieldErrors[k] ??= []).push(issue.message);
    }
    return { error: "Revise os campos destacados.", fieldErrors, expected: true };
  }
  const pg = e as PgLikeError;
  switch (pg?.code) {
    case "23505":
      return { error: "Já existe um registro com esses dados (duplicidade).", expected: true };
    case "23503":
      return { error: "Este registro está vinculado a outro registro ou o vínculo não existe mais.", expected: true };
    case "23514":
      return { error: `Dados inconsistentes (${pg.constraint_name ?? "regra de validação"}).`, expected: true };
    case "23502":
      return { error: "Campo obrigatório não informado.", expected: true };
    case "22P02":
    case "22007":
    case "22008":
      return { error: "Valor em formato inválido.", expected: true };
    case "P0001":
      return { error: pg.message ?? "Operação não permitida.", expected: true };
  }
  const msg = String((e as Error)?.message ?? e);
  if (/ECONNREFUSED|ENOTFOUND|ETIMEDOUT|CONNECT_TIMEOUT|connection/i.test(msg)) {
    return { error: "Sem conexão com o banco de dados. Verifique a conexão e tente novamente.", expected: false };
  }
  return { error: "Não foi possível concluir a operação. O erro foi registrado.", expected: false };
}

/** Executa uma operação de escrita com limite de requisições e tratamento de erro padronizado. */
export async function runAction<T>(scope: string, fn: () => Promise<T>, opts: { rateLimit?: boolean } = {}): Promise<ActionResult<T>> {
  try {
    if (opts.rateLimit !== false) await enforceRateLimit("write");
    const data = await fn();
    return { ok: true, data };
  } catch (e) {
    const t = translateError(e);
    if (!t.expected) await logEvent("error", scope, String((e as Error)?.stack ?? e));
    return { ok: false, error: t.error, fieldErrors: t.fieldErrors };
  }
}
