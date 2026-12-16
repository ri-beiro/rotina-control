import { NextResponse, type NextRequest } from "next/server";
import { storageDriver } from "@/lib/server/env";
import { logEvent } from "@/lib/server/log";
import { DB_CHUNK, MAX_OBJECT_BYTES, putDbPart, putObject, verifyLocalSignature, type Bucket } from "@/lib/server/storage";

const BUCKETS = new Set(["evidencias", "apresentacoes", "importacoes"]);

/**
 * Upload por link assinado e temporário.
 *  - local:    arquivo inteiro (somente desenvolvimento)
 *  - database: em partes (?part=N&total=T), cada uma abaixo do limite de corpo da Vercel
 */
export async function PUT(req: NextRequest) {
  const driver = storageDriver();
  if (driver === "supabase") return NextResponse.json({ error: "Indisponível." }, { status: 404 });
  const q = req.nextUrl.searchParams;
  const bucket = q.get("bucket") ?? "";
  const path = q.get("path") ?? "";
  if (!BUCKETS.has(bucket) || !verifyLocalSignature("put", bucket, path, Number(q.get("exp")), q.get("sig") ?? "")) {
    return NextResponse.json({ error: "Upload não autorizado ou expirado." }, { status: 403 });
  }
  const limit = driver === "database" ? DB_CHUNK + 1024 : MAX_OBJECT_BYTES;
  const len = Number(req.headers.get("content-length") ?? 0);
  if (len > limit) return NextResponse.json({ error: "Arquivo muito grande." }, { status: 413 });
  const buf = new Uint8Array(await req.arrayBuffer());
  if (buf.length > limit) return NextResponse.json({ error: "Arquivo muito grande." }, { status: 413 });
  const type = req.headers.get("content-type") ?? "application/octet-stream";
  try {
    if (driver === "database") {
      await putDbPart(bucket as Bucket, path, Number(q.get("part") ?? 0), Number(q.get("total") ?? 1), buf, type);
    } else {
      await putObject(bucket as Bucket, path, buf, type);
    }
  } catch (e) {
    await logEvent("warn", "storage:upload", (e as Error).message, { bucket, path });
    return NextResponse.json({ error: String((e as Error).message) }, { status: 409 });
  }
  return NextResponse.json({ ok: true });
}
