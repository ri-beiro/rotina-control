import { NextResponse } from "next/server";
import { sql } from "@/lib/server/db";
import { storageDriver } from "@/lib/server/env";

export const dynamic = "force-dynamic";

/** Verificação de saúde pública: informa só se o banco responde (nenhum dado é exposto). */
export async function GET() {
  const started = Date.now();
  try {
    await sql()`select 1`;
    return NextResponse.json({ ok: true, db: "ok", storage: storageDriver(), ms: Date.now() - started });
  } catch (e) {
    console.error("[health] banco indisponível:", (e as Error).message);
    return NextResponse.json({ ok: false, db: "indisponível" }, { status: 503 });
  }
}
