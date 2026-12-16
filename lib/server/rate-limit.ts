import "server-only";
import { headers } from "next/headers";
import { sql } from "./db";
import { env } from "./env";

export class RateLimitError extends Error {
  constructor() {
    super("Muitas operações em pouco tempo. Aguarde alguns segundos e tente novamente.");
  }
}

async function clientKey(): Promise<string> {
  try {
    const h = await headers();
    return (h.get("x-forwarded-for")?.split(",")[0] ?? h.get("x-real-ip") ?? "local").trim();
  } catch {
    return "local";
  }
}

/** Janela fixa de 1 minuto, persistida no Postgres (funciona entre instâncias serverless). */
export async function enforceRateLimit(scope: string, limit = env().RATE_LIMIT_WRITES_PER_MINUTE) {
  const bucket = `${scope}:${await clientKey()}`;
  const [row] = await sql()`
    insert into rate_limits (bucket, window_start, hits)
    values (${bucket}, date_trunc('minute', now()), 1)
    on conflict (bucket, window_start) do update set hits = rate_limits.hits + 1
    returning hits`;
  if (Math.random() < 0.02) {
    await sql()`delete from rate_limits where window_start < now() - interval '1 hour'`;
  }
  if (row.hits > limit) throw new RateLimitError();
}
