"use client";
import { finalizeUploadAction, prepareUploadAction } from "@/app/actions/evidence";
import type { EvidenceLink, EvidenceMeta } from "@/lib/server/evidence";

import type { UploadTarget } from "@/lib/server/storage";

async function errorOf(res: Response) {
  try {
    const j = await res.json();
    if (j?.error) return `${j.error}`;
  } catch {}
  return `Falha no envio do arquivo (${res.status}).`;
}

/** Envia um arquivo ao destino assinado criado pelo servidor (Supabase, local ou em partes). */
export async function putTo(target: UploadTarget, body: Blob, contentType: string, onProgress?: (fraction: number) => void) {
  if (target.method === "chunked") {
    const total = Math.max(1, Math.ceil(body.size / target.chunkSize));
    for (let i = 0; i < total; i++) {
      const part = body.slice(i * target.chunkSize, (i + 1) * target.chunkSize);
      const res = await fetch(`${target.url}&part=${i}&total=${total}`, { method: "PUT", body: part, headers: { "content-type": contentType } });
      if (!res.ok) throw new Error(await errorOf(res));
      onProgress?.((i + 1) / total);
    }
    return;
  }
  const url = target.method === "supabase" ? target.signedUrl : target.url;
  const headers: Record<string, string> = { "content-type": contentType };
  if (target.method === "supabase") headers["x-upsert"] = "false";
  const res = await fetch(url, { method: "PUT", body, headers });
  if (!res.ok) throw new Error(await errorOf(res));
  onProgress?.(1);
}

function loadImage(file: Blob): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => resolve(img);
    img.onerror = () => reject(new Error("Imagem inválida."));
    img.src = URL.createObjectURL(file);
  });
}

function canvasBlob(img: HTMLImageElement, maxSide: number, quality: number): Promise<Blob> {
  const scale = Math.min(1, maxSide / Math.max(img.naturalWidth, img.naturalHeight));
  const w = Math.round(img.naturalWidth * scale);
  const h = Math.round(img.naturalHeight * scale);
  const c = document.createElement("canvas");
  c.width = w;
  c.height = h;
  const ctx = c.getContext("2d")!;
  ctx.fillStyle = "#fff";
  ctx.fillRect(0, 0, w, h);
  ctx.drawImage(img, 0, 0, w, h);
  return new Promise((resolve, reject) => c.toBlob((b) => (b ? resolve(b) : reject(new Error("Falha ao processar imagem."))), "image/jpeg", quality));
}

export interface UploadInput {
  file: File;
  meta: EvidenceMeta;
  links?: EvidenceLink[];
  albumIds?: string[];
}

/** Envia um arquivo direto ao armazenamento (URL assinada) e registra a evidência. */
export async function uploadEvidence({ file, meta, links = [], albumIds = [] }: UploadInput) {
  let body: Blob = file;
  let mime = file.type || "application/octet-stream";
  let name = file.name;
  let width: number | null = null;
  let height: number | null = null;
  let thumb: Blob | null = null;

  if (mime.startsWith("image/")) {
    const img = await loadImage(file);
    width = img.naturalWidth;
    height = img.naturalHeight;
    if (!["image/jpeg", "image/png", "image/gif"].includes(mime)) {
      // WebP/HEIC/etc. → JPEG de alta qualidade (compatível com PDF e PowerPoint)
      body = await canvasBlob(img, 4000, 0.92);
      mime = "image/jpeg";
      name = name.replace(/\.[^.]+$/, "") + ".jpg";
    }
    thumb = await canvasBlob(img, 640, 0.82);
    URL.revokeObjectURL(img.src);
  }

  const prep = await prepareUploadAction({ fileName: name, mime, size: body.size, withThumbnail: !!thumb });
  if (!prep.ok) throw new Error(prep.error);
  await putTo(prep.data.file, body, mime);
  if (prep.data.thumb && thumb) await putTo(prep.data.thumb, thumb, "image/jpeg");

  const fin = await finalizeUploadAction({
    id: prep.data.id,
    path: prep.data.file.path,
    thumbPath: prep.data.thumb?.path ?? null,
    originalName: name,
    width,
    height,
    meta,
    links,
    albumIds,
  });
  if (!fin.ok) throw new Error(fin.error);
  return fin.data;
}
