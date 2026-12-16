import { NextResponse } from "next/server";
import { buildBackup } from "@/lib/server/backup";
import { enforceRateLimit, RateLimitError } from "@/lib/server/rate-limit";
import { logEvent } from "@/lib/server/log";

export const dynamic = "force-dynamic";

export async function GET() {
  try {
    await enforceRateLimit("backup", 3);
    const data = await buildBackup();
    await logEvent("info", "backup", "Backup lógico exportado", { tables: Object.keys(data.tables).length });
    const stamp = data.generated_at.slice(0, 19).replace(/[:T]/g, "-");
    return new NextResponse(JSON.stringify(data), {
      headers: {
        "Content-Type": "application/json; charset=utf-8",
        "Content-Disposition": `attachment; filename="backup-rotina-${stamp}.json"`,
        "Cache-Control": "no-store",
      },
    });
  } catch (e) {
    if (e instanceof RateLimitError) return NextResponse.json({ error: e.message }, { status: 429 });
    await logEvent("error", "backup", "Falha ao gerar backup", { error: String(e) });
    return NextResponse.json({ error: "Não foi possível gerar o backup." }, { status: 500 });
  }
}
