import { NextResponse, type NextRequest } from "next/server";
import { sql } from "@/lib/server/db";
import { storageDriver } from "@/lib/server/env";

export const dynamic = "force-dynamic";

function withTimeout<T>(p: Promise<T>, ms: number): Promise<T> {
  return Promise.race([p, new Promise<T>((_, rej) => setTimeout(() => rej(new Error(`timeout ${ms}ms`)), ms))]);
}

/**
 * Verificação de saúde pública: informa só se o banco responde (nenhum dado é exposto).
 * ?etapas=1 mede, sem retornar dados, o tempo de cada consulta do painel (diagnóstico).
 */
export async function GET(req: NextRequest) {
  const started = Date.now();
  try {
    await withTimeout(sql()`select 1`, 15000);
  } catch (e) {
    console.error("[health] banco indisponível:", (e as Error).message);
    return NextResponse.json({ ok: false, db: "indisponível" }, { status: 503 });
  }
  const out: Record<string, unknown> = { ok: true, db: "ok", storage: storageDriver(), ms: Date.now() - started, region: process.env.VERCEL_REGION ?? null };
  if (req.nextUrl.searchParams.get("etapas") === "1") {
    const steps: Record<string, string> = {};
    const run = async (name: string, f: () => Promise<unknown>) => {
      const t0 = Date.now();
      try {
        await withTimeout(f(), 20000);
        steps[name] = `${Date.now() - t0}ms`;
      } catch (e) {
        steps[name] = `ERRO ${(e as Error).message.slice(0, 160)} (${Date.now() - t0}ms)`;
      }
      console.log(`[health] ${name}: ${steps[name]}`);
    };
    const { loadLookups } = await import("@/lib/server/lookups");
    const { dashboardData } = await import("@/lib/server/indicators");
    await run("lookups", () => loadLookups());
    await run("dashboard", () => dashboardData(undefined, {}));
    out.steps = steps;
  }
  return NextResponse.json(out);
}
