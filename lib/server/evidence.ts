import "server-only";
import { createHash, randomUUID } from "node:crypto";
import { fileTypeFromBuffer } from "file-type";
import { z } from "zod";
import { sql, tx, type Tx } from "./db";
import { UserError } from "./action";
import { createUploadTarget, getObject, removeObjects, signedReadUrl, signedReadUrls } from "./storage";
import { EVIDENCE_FKS, EVIDENCE_FK_TABLE, type EvidenceFk } from "@/lib/resources/registry";
import { isISODate } from "@/lib/domain/dates";

const MB = 1024 * 1024;

const IMAGE_MIME = ["image/jpeg", "image/png", "image/gif"];
const DOC_MIME: Record<string, string> = {
  "application/pdf": "pdf",
  "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet": "planilha",
  "application/vnd.ms-excel": "planilha",
  "application/vnd.openxmlformats-officedocument.wordprocessingml.document": "documento",
  "application/msword": "documento",
  "application/vnd.openxmlformats-officedocument.presentationml.presentation": "apresentacao",
  "application/vnd.ms-powerpoint": "apresentacao",
  "text/csv": "planilha",
  "text/plain": "outro",
};
const CFB_EXT: Record<string, string> = { doc: "application/msword", xls: "application/vnd.ms-excel", ppt: "application/vnd.ms-powerpoint" };

export function evidenceTypeFor(mime: string): string {
  if (IMAGE_MIME.includes(mime)) return "fotografia";
  return DOC_MIME[mime] ?? "outro";
}

export function isAllowedMime(mime: string) {
  return IMAGE_MIME.includes(mime) || mime in DOC_MIME;
}

async function limits() {
  const [row] = await sql()`select value from app_settings where key = 'uploads'`;
  const v = (row?.value ?? {}) as { max_image_mb?: number; max_document_mb?: number };
  return { image: (v.max_image_mb ?? 15) * MB, document: (v.max_document_mb ?? 25) * MB };
}

export function safeFileName(name: string): string {
  const base = name.normalize("NFD").replace(/[̀-ͯ]/g, "").replace(/[^\w.\-]+/g, "_").replace(/_+/g, "_");
  return base.slice(-120) || "arquivo";
}

/** Detecta o tipo real pelo conteúdo (magic bytes), não pela extensão. */
export async function detectMime(buf: Uint8Array, fileName: string): Promise<string | null> {
  const ext = fileName.split(".").pop()?.toLowerCase() ?? "";
  const ft = await fileTypeFromBuffer(buf);
  if (ft) {
    if (ft.mime === "application/x-cfb") return CFB_EXT[ext] ?? null;
    if (ft.ext === "zip") return null; // zip genérico não é aceito
    return ft.mime;
  }
  if (ext === "csv" || ext === "txt") {
    // texto puro: rejeita binários
    const sample = buf.subarray(0, 4096);
    if (sample.includes(0)) return null;
    return ext === "csv" ? "text/csv" : "text/plain";
  }
  return null;
}

// ---------------------------------------------------------------------
// Metadados e vínculos
// ---------------------------------------------------------------------
export const linkSchema = z.object({
  fk: z.enum(EVIDENCE_FKS),
  id: z.string().uuid(),
});
export type EvidenceLink = z.infer<typeof linkSchema>;

const empty = (v: unknown) => (typeof v === "string" && v.trim() === "" ? null : v);

export const metaSchema = z.object({
  title: z.string().trim().min(1, "Informe um título.").max(200),
  description: z.preprocess(empty, z.string().trim().max(4000).nullable()).optional(),
  caption: z.preprocess(empty, z.string().trim().max(500).nullable()).optional(),
  taken_on: z.string().refine(isISODate, "Data inválida."),
  front_id: z.preprocess(empty, z.string().uuid().nullable()).optional(),
  theme_id: z.preprocess(empty, z.string().uuid().nullable()).optional(),
  evidence_type: z.enum(["fotografia", "pdf", "planilha", "documento", "apresentacao", "link", "outro"]).optional(),
});
export type EvidenceMeta = z.infer<typeof metaSchema>;

async function assertRecordExists(t: Tx, link: EvidenceLink) {
  const target = EVIDENCE_FK_TABLE[link.fk];
  const [row] = await t`select 1 from ${t(target.table)} where id = ${link.id}`;
  if (!row) throw new UserError(`${target.label} não encontrado(a) para vincular a evidência.`);
}

async function insertLinks(t: Tx, evidenceId: string, links: EvidenceLink[], albumIds: string[]) {
  for (const l of links) {
    await assertRecordExists(t, l);
    await t`insert into record_evidence ${t({ evidence_id: evidenceId, [l.fk]: l.id })} on conflict do nothing`;
  }
  for (const a of albumIds) {
    await t`insert into evidence_album_items (album_id, evidence_id, sort_order)
            values (${a}, ${evidenceId}, (select coalesce(max(sort_order), 0) + 1 from evidence_album_items where album_id = ${a}))
            on conflict do nothing`;
  }
}

// ---------------------------------------------------------------------
// Upload em duas etapas: preparar (URL assinada) → finalizar (validar)
// ---------------------------------------------------------------------
export const prepareSchema = z.object({
  fileName: z.string().min(1).max(255),
  mime: z.string().max(200),
  size: z.number().int().positive(),
  withThumbnail: z.boolean().default(false),
});

export async function prepareUpload(input: z.infer<typeof prepareSchema>) {
  const p = prepareSchema.parse(input);
  if (!isAllowedMime(p.mime)) throw new UserError("Tipo de arquivo não permitido. Envie fotos (JPG, PNG), PDF, Excel, Word ou PowerPoint.");
  const lim = await limits();
  const max = IMAGE_MIME.includes(p.mime) ? lim.image : lim.document;
  if (p.size > max) throw new UserError(`Arquivo acima do limite de ${Math.round(max / MB)} MB.`);
  const id = randomUUID();
  const now = new Date();
  const path = `${now.getUTCFullYear()}/${String(now.getUTCMonth() + 1).padStart(2, "0")}/${id}/${safeFileName(p.fileName)}`;
  const file = await createUploadTarget("evidencias", path);
  const thumb = p.withThumbnail && IMAGE_MIME.includes(p.mime) ? await createUploadTarget("evidencias", `thumbs/${id}.jpg`) : null;
  return { id, file, thumb };
}

export const finalizeSchema = z.object({
  id: z.string().uuid(),
  path: z.string().min(1).max(400),
  thumbPath: z.string().max(400).nullable().optional(),
  originalName: z.string().max(255),
  width: z.number().int().positive().nullable().optional(),
  height: z.number().int().positive().nullable().optional(),
  meta: metaSchema,
  links: z.array(linkSchema).max(20).default([]),
  albumIds: z.array(z.string().uuid()).max(20).default([]),
});

export async function finalizeUpload(input: z.infer<typeof finalizeSchema>) {
  const p = finalizeSchema.parse(input);
  if (!p.path.includes(`/${p.id}/`)) throw new UserError("Upload inválido.");
  if (p.thumbPath && p.thumbPath !== `thumbs/${p.id}.jpg`) throw new UserError("Miniatura inválida.");

  let buf: Buffer;
  try {
    buf = await getObject("evidencias", p.path);
  } catch {
    throw new UserError("O arquivo não chegou ao armazenamento. Tente enviar novamente.");
  }
  const cleanup = () => removeObjects("evidencias", [p.path, ...(p.thumbPath ? [p.thumbPath] : [])]).catch(() => {});

  const mime = await detectMime(buf, p.originalName);
  if (!mime || !isAllowedMime(mime)) {
    await cleanup();
    throw new UserError("O conteúdo do arquivo não corresponde a um tipo permitido.");
  }
  const lim = await limits();
  if (buf.length > (IMAGE_MIME.includes(mime) ? lim.image : lim.document)) {
    await cleanup();
    throw new UserError("Arquivo acima do limite permitido.");
  }
  const sha256 = createHash("sha256").update(buf).digest("hex");

  return tx(async (t) => {
    const [dup] = await t`select id, title from evidence_files where sha256 = ${sha256} and deleted_at is null`;
    if (dup) {
      // mesmo arquivo já armazenado: reaproveita, sem duplicar fisicamente
      await insertLinks(t, dup.id as string, p.links, p.albumIds);
      await cleanup();
      return { id: dup.id as string, reused: true, title: dup.title as string };
    }
    await t`insert into evidence_files ${t({
      id: p.id,
      title: p.meta.title,
      description: p.meta.description ?? null,
      caption: p.meta.caption ?? null,
      taken_on: p.meta.taken_on,
      front_id: p.meta.front_id ?? null,
      theme_id: p.meta.theme_id ?? null,
      evidence_type: p.meta.evidence_type ?? evidenceTypeFor(mime),
      storage_path: p.path,
      thumbnail_path: p.thumbPath ?? null,
      original_name: p.originalName,
      mime_type: mime,
      size_bytes: buf.length,
      sha256,
      width: p.width ?? null,
      height: p.height ?? null,
    })}`;
    await insertLinks(t, p.id, p.links, p.albumIds);
    return { id: p.id, reused: false, title: p.meta.title };
  });
}

export const externalSchema = z.object({
  url: z.string().trim().url("Informe um link válido (https://...).").refine((u) => /^https?:\/\//i.test(u), "Use um link http(s)."),
  meta: metaSchema,
  links: z.array(linkSchema).max(20).default([]),
  albumIds: z.array(z.string().uuid()).max(20).default([]),
});

export async function createExternalEvidence(input: z.infer<typeof externalSchema>) {
  const p = externalSchema.parse(input);
  return tx(async (t) => {
    const [row] = await t`insert into evidence_files ${t({
      title: p.meta.title,
      description: p.meta.description ?? null,
      caption: p.meta.caption ?? null,
      taken_on: p.meta.taken_on,
      front_id: p.meta.front_id ?? null,
      theme_id: p.meta.theme_id ?? null,
      evidence_type: "link",
      external_url: p.url,
    })} returning id`;
    await insertLinks(t, row.id as string, p.links, p.albumIds);
    return { id: row.id as string };
  });
}

export async function linkEvidence(evidenceId: string, link: EvidenceLink) {
  const l = linkSchema.parse(link);
  return tx((t) => insertLinks(t, z.string().uuid().parse(evidenceId), [l], []));
}

export async function unlinkEvidence(evidenceId: string, link: EvidenceLink) {
  const l = linkSchema.parse(link);
  return tx(async (t) => {
    await t`delete from record_evidence where evidence_id = ${evidenceId} and ${t(l.fk)} = ${l.id}`;
  });
}

export async function updateEvidenceMeta(id: string, meta: EvidenceMeta) {
  const m = metaSchema.parse(meta);
  return tx(async (t) => {
    const values = {
      title: m.title, description: m.description ?? null, caption: m.caption ?? null, taken_on: m.taken_on,
      front_id: m.front_id ?? null, theme_id: m.theme_id ?? null,
      ...(m.evidence_type ? { evidence_type: m.evidence_type } : {}),
    };
    const r = await t`update evidence_files set ${t(values)} where id = ${id} returning id`;
    if (!r.length) throw new UserError("Evidência não encontrada.");
  });
}

/** Exclusão controlada: vai para a lixeira, mantendo arquivo e vínculos. */
export async function trashEvidence(id: string, trashed: boolean) {
  return tx(async (t) => {
    if (!trashed) {
      const [row] = await t`select sha256 from evidence_files where id = ${id}`;
      if (row?.sha256) {
        const [dup] = await t`select 1 from evidence_files where sha256 = ${row.sha256} and deleted_at is null and id <> ${id}`;
        if (dup) throw new UserError("Já existe uma evidência ativa com o mesmo arquivo.");
      }
    }
    const r = await t`update evidence_files set deleted_at = ${trashed ? new Date() : null} where id = ${id} returning id`;
    if (!r.length) throw new UserError("Evidência não encontrada.");
  });
}

/** Remove definitivamente (somente da lixeira): apaga vínculos e o arquivo físico. */
export async function purgeEvidence(id: string) {
  const paths = await tx(async (t) => {
    const [row] = await t`select storage_path, thumbnail_path, deleted_at from evidence_files where id = ${id} for update`;
    if (!row) throw new UserError("Evidência não encontrada.");
    if (!row.deleted_at) throw new UserError("Mova a evidência para a lixeira antes de excluir definitivamente.");
    await t`update evidence_albums set cover_evidence_id = null where cover_evidence_id = ${id}`;
    await t`delete from evidence_files where id = ${id}`;
    return [row.storage_path, row.thumbnail_path].filter(Boolean) as string[];
  });
  await removeObjects("evidencias", paths);
}

// ---------------------------------------------------------------------
// Leitura
// ---------------------------------------------------------------------
export interface EvidenceView {
  id: string;
  title: string;
  description: string | null;
  caption: string | null;
  taken_on: string;
  front_code: string | null;
  front_id: string | null;
  theme_id: string | null;
  theme_label: string | null;
  evidence_type: string;
  mime_type: string | null;
  size_bytes: number | null;
  external_url: string | null;
  original_name: string | null;
  storage_path: string | null;
  thumbnail_path: string | null;
  width: number | null;
  height: number | null;
  deleted_at: string | null;
  created_at: string;
  link_count: number;
  thumbUrl: string | null;
  fileUrl: string | null;
}

export async function withUrls<T extends { storage_path: string | null; thumbnail_path: string | null; mime_type: string | null }>(rows: T[]) {
  const paths = rows.flatMap((r) => [r.thumbnail_path, r.mime_type?.startsWith("image/") ? r.storage_path : null]).filter(Boolean) as string[];
  const urls = await signedReadUrls("evidencias", [...new Set(paths)], 3600);
  return rows.map((r) => ({
    ...r,
    thumbUrl: r.thumbnail_path ? urls[r.thumbnail_path] ?? null : r.mime_type?.startsWith("image/") && r.storage_path ? urls[r.storage_path] ?? null : null,
    fileUrl: r.mime_type?.startsWith("image/") && r.storage_path ? urls[r.storage_path] ?? null : null,
  }));
}

export async function evidenceForRecord(fk: EvidenceFk, recordId: string): Promise<EvidenceView[]> {
  const s = sql();
  const rows = await s`
    select e.*, (select code from fronts f where f.id = e.front_id) as front_code,
           (select number || '. ' || name from themes th where th.id = e.theme_id) as theme_label,
           (select count(*) from record_evidence x where x.evidence_id = e.id) as link_count
      from record_evidence re join evidence_files e on e.id = re.evidence_id
     where re.${s(fk)} = ${recordId} and e.deleted_at is null
     order by e.taken_on desc, e.created_at desc`;
  return (await withUrls(rows as unknown as EvidenceView[])) as EvidenceView[];
}

export async function evidenceDownloadUrl(id: string) {
  const [row] = await sql()`select storage_path, external_url, original_name from evidence_files where id = ${id}`;
  if (!row) throw new UserError("Evidência não encontrada.");
  if (row.external_url) return row.external_url as string;
  return signedReadUrl("evidencias", row.storage_path as string, { expiresIn: 300, download: (row.original_name as string) ?? undefined });
}

export async function evidencePreviewUrl(id: string) {
  const [row] = await sql()`select storage_path, external_url from evidence_files where id = ${id}`;
  if (!row) throw new UserError("Evidência não encontrada.");
  if (row.external_url) return row.external_url as string;
  return signedReadUrl("evidencias", row.storage_path as string, { expiresIn: 600 });
}

export async function evidenceLinks(id: string) {
  const s = sql();
  const [re] = [await s`select * from record_evidence where evidence_id = ${id}`];
  const out: { fk: EvidenceFk; id: string; label: string; title: string }[] = [];
  for (const row of re) {
    const fk = EVIDENCE_FKS.find((k) => row[k]);
    if (!fk) continue;
    const meta = EVIDENCE_FK_TABLE[fk];
    const [t] = await s.unsafe(`select ${meta.titleSql} as title from ${meta.table} where id = $1`, [row[fk] as string]);
    out.push({ fk, id: row[fk] as string, label: meta.label, title: (t?.title as string) ?? "—" });
  }
  return out;
}
