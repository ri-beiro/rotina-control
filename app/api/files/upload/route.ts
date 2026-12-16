import { NextResponse, type NextRequest } from "next/server";
import { storageDriver } from "@/lib/server/env";
import { putObject, verifyLocalSignature, type Bucket } from "@/lib/server/storage";

const MAX = 30 * 1024 * 1024;

/** Upload para o armazenamento local (somente desenvolvimento). */
export async function PUT(req: NextRequest) {
  if (storageDriver() !== "local") return NextResponse.json({ error: "Indisponível." }, { status: 404 });
  const q = req.nextUrl.searchParams;
  const bucket = q.get("bucket") ?? "";
  const path = q.get("path") ?? "";
  if (!verifyLocalSignature("put", bucket, path, Number(q.get("exp")), q.get("sig") ?? "")) {
    return NextResponse.json({ error: "Upload não autorizado ou expirado." }, { status: 403 });
  }
  const len = Number(req.headers.get("content-length") ?? 0);
  if (len > MAX) return NextResponse.json({ error: "Arquivo muito grande." }, { status: 413 });
  const buf = new Uint8Array(await req.arrayBuffer());
  if (buf.length > MAX) return NextResponse.json({ error: "Arquivo muito grande." }, { status: 413 });
  try {
    await putObject(bucket as Bucket, path, buf, req.headers.get("content-type") ?? "application/octet-stream");
  } catch (e) {
    return NextResponse.json({ error: String((e as Error).message) }, { status: 409 });
  }
  return NextResponse.json({ ok: true });
}
