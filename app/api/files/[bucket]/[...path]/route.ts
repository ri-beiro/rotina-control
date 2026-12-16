import { readFile } from "node:fs/promises";
import { NextResponse, type NextRequest } from "next/server";
import { storageDriver } from "@/lib/server/env";
import { localFilePath, verifyLocalSignature, type Bucket } from "@/lib/server/storage";

const BUCKETS = new Set(["evidencias", "apresentacoes", "importacoes"]);
const TYPES: Record<string, string> = {
  jpg: "image/jpeg", jpeg: "image/jpeg", png: "image/png", gif: "image/gif", pdf: "application/pdf",
  pptx: "application/vnd.openxmlformats-officedocument.presentationml.presentation",
  xlsx: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
  docx: "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
};

/** Leitura de arquivo do armazenamento local por link assinado e temporário. */
export async function GET(req: NextRequest, ctx: { params: Promise<{ bucket: string; path: string[] }> }) {
  if (storageDriver() !== "local") return NextResponse.json({ error: "Indisponível." }, { status: 404 });
  const { bucket, path } = await ctx.params;
  const p = path.map(decodeURIComponent).join("/");
  const exp = Number(req.nextUrl.searchParams.get("exp"));
  const sig = req.nextUrl.searchParams.get("sig") ?? "";
  if (!BUCKETS.has(bucket) || !verifyLocalSignature("get", bucket, p, exp, sig)) {
    return NextResponse.json({ error: "Link inválido ou expirado." }, { status: 403 });
  }
  try {
    const data = await readFile(localFilePath(bucket as Bucket, p));
    const ext = p.split(".").pop()?.toLowerCase() ?? "";
    const download = req.nextUrl.searchParams.get("download");
    const headers: Record<string, string> = {
      "content-type": TYPES[ext] ?? "application/octet-stream",
      "cache-control": "private, max-age=600",
      "x-content-type-options": "nosniff",
    };
    if (download) headers["content-disposition"] = `attachment; filename*=UTF-8''${encodeURIComponent(download)}`;
    return new NextResponse(new Uint8Array(data), { headers });
  } catch {
    return NextResponse.json({ error: "Arquivo não encontrado." }, { status: 404 });
  }
}
