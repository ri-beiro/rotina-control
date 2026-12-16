import { NextResponse, type NextRequest } from "next/server";
import { logEvent } from "@/lib/server/log";
import { enforceRateLimit } from "@/lib/server/rate-limit";

/** Recebe erros ocorridos no navegador e os registra em app_events (diagnóstico). */
export async function POST(req: NextRequest) {
  try {
    await enforceRateLimit("client-error", 20);
  } catch {
    return new NextResponse(null, { status: 429 });
  }
  const text = (await req.text()).slice(0, 4000);
  let body: Record<string, unknown> = {};
  try {
    body = JSON.parse(text);
  } catch {
    body = { raw: text };
  }
  const message = String(body.message ?? "erro no navegador").slice(0, 500);
  await logEvent("error", "client", message, {
    stack: String(body.stack ?? "").slice(0, 2000),
    url: String(body.url ?? "").slice(0, 300),
    ua: (req.headers.get("user-agent") ?? "").slice(0, 300),
    kind: String(body.kind ?? "").slice(0, 40),
  });
  return new NextResponse(null, { status: 204 });
}
