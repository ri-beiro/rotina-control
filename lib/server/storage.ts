import "server-only";
import { createHmac, timingSafeEqual } from "node:crypto";
import { mkdir, readFile, rm, writeFile, stat } from "node:fs/promises";
import { dirname, join, resolve, sep } from "node:path";
import { createClient, type SupabaseClient } from "@supabase/supabase-js";
import { env, storageDriver } from "./env";
import { sql } from "./db";

/**
 * Armazenamento de arquivos.
 *  - supabase: Supabase Storage (buckets privados, URLs assinadas temporárias)
 *  - database: tabelas app_files/app_file_parts no próprio Postgres (privado, sem chave service_role)
 *  - local:    disco local, apenas para desenvolvimento e testes
 */
export type Bucket = "evidencias" | "apresentacoes" | "importacoes";

export type UploadTarget =
  | { method: "supabase"; signedUrl: string; token: string; path: string }
  | { method: "local"; url: string; path: string }
  | { method: "chunked"; url: string; path: string; chunkSize: number };

/** Tamanho de cada parte no driver "database" (abaixo do limite de 4,5 MB das funções da Vercel). */
export const DB_CHUNK = 3.5 * 1024 * 1024;
export const MAX_OBJECT_BYTES = 30 * 1024 * 1024;

let supa: SupabaseClient | null = null;
function supabase(): SupabaseClient {
  if (!supa) {
    const e = env();
    supa = createClient(e.SUPABASE_URL!, e.SUPABASE_SERVICE_ROLE_KEY!, {
      auth: { persistSession: false, autoRefreshToken: false },
    });
  }
  return supa;
}

function localRoot(): string {
  return resolve(process.cwd(), env().LOCAL_STORAGE_DIR);
}

function localPath(bucket: Bucket, path: string): string {
  const root = resolve(localRoot(), bucket);
  const full = resolve(root, path);
  if (!full.startsWith(root + sep)) throw new Error("Caminho de arquivo inválido.");
  return full;
}

function signingSecret(): string {
  const s = env().ACCESS_SECRET;
  if (s) return s;
  if (env().NODE_ENV === "production") throw new Error("ACCESS_SECRET não configurado.");
  return "dev-only-local-storage-signing-secret";
}

export function signLocal(op: "get" | "put", bucket: string, path: string, exp: number): string {
  return createHmac("sha256", signingSecret()).update(`${op}:${bucket}:${path}:${exp}`).digest("hex");
}

export function verifyLocalSignature(op: "get" | "put", bucket: string, path: string, exp: number, sig: string): boolean {
  if (!Number.isFinite(exp) || exp * 1000 < Date.now()) return false;
  const expected = Buffer.from(signLocal(op, bucket, path, exp));
  const given = Buffer.from(sig);
  return expected.length === given.length && timingSafeEqual(expected, given);
}

export async function putObject(bucket: Bucket, path: string, data: Uint8Array, contentType: string) {
  if (storageDriver() === "supabase") {
    const { error } = await supabase().storage.from(bucket).upload(path, data, { contentType, upsert: false });
    if (error) throw new Error(`Falha ao gravar arquivo: ${error.message}`);
    return;
  }
  if (storageDriver() === "database") {
    const parts = Math.max(1, Math.ceil(data.length / DB_CHUNK));
    await sql().begin(async (t) => {
      await t`insert into app_files (bucket, path, content_type, size, parts)
              values (${bucket}, ${path}, ${contentType}, ${data.length}, ${parts})`;
      for (let i = 0; i < parts; i++) {
        const chunk = Buffer.from(data.subarray(i * DB_CHUNK, (i + 1) * DB_CHUNK));
        await t`insert into app_file_parts (bucket, path, part, data) values (${bucket}, ${path}, ${i}, ${chunk})`;
      }
    });
    return;
  }
  const full = localPath(bucket, path);
  await mkdir(dirname(full), { recursive: true });
  await writeFile(full, data, { flag: "wx" });
}

export async function getObject(bucket: Bucket, path: string): Promise<Buffer> {
  if (storageDriver() === "supabase") {
    const { data, error } = await supabase().storage.from(bucket).download(path);
    if (error || !data) throw new Error(`Arquivo não encontrado: ${error?.message ?? path}`);
    return Buffer.from(await data.arrayBuffer());
  }
  if (storageDriver() === "database") {
    const meta = await dbFileMeta(bucket, path);
    if (!meta) throw new Error(`Arquivo não encontrado: ${path}`);
    const chunks: Buffer[] = [];
    for (let i = 0; i < meta.parts; i++) chunks.push(await dbFilePart(bucket, path, i));
    return Buffer.concat(chunks);
  }
  return readFile(localPath(bucket, path));
}

export async function objectSize(bucket: Bucket, path: string): Promise<number | null> {
  if (storageDriver() === "supabase") {
    const folder = path.split("/").slice(0, -1).join("/");
    const name = path.split("/").pop()!;
    const { data } = await supabase().storage.from(bucket).list(folder, { search: name, limit: 10 });
    const f = data?.find((x) => x.name === name);
    return f ? Number((f.metadata as { size?: number } | null)?.size ?? 0) : null;
  }
  if (storageDriver() === "database") return (await dbFileMeta(bucket, path))?.size ?? null;
  try {
    return (await stat(localPath(bucket, path))).size;
  } catch {
    return null;
  }
}

export async function removeObjects(bucket: Bucket, paths: string[]) {
  if (!paths.length) return;
  if (storageDriver() === "supabase") {
    const { error } = await supabase().storage.from(bucket).remove(paths);
    if (error) throw new Error(`Falha ao remover arquivo: ${error.message}`);
    return;
  }
  if (storageDriver() === "database") {
    await sql().begin(async (t) => {
      await t`delete from app_file_parts where bucket = ${bucket} and path in ${t(paths)}`;
      await t`delete from app_files where bucket = ${bucket} and path in ${t(paths)}`;
    });
    return;
  }
  await Promise.all(paths.map((p) => rm(localPath(bucket, p), { force: true })));
}

/** URL temporária de leitura (padrão: 10 minutos). */
export async function signedReadUrl(bucket: Bucket, path: string, opts: { expiresIn?: number; download?: string } = {}) {
  const expiresIn = opts.expiresIn ?? 600;
  if (storageDriver() === "supabase") {
    const { data, error } = await supabase()
      .storage.from(bucket)
      .createSignedUrl(path, expiresIn, opts.download ? { download: opts.download } : undefined);
    if (error || !data) throw new Error(`Falha ao gerar link: ${error?.message}`);
    return data.signedUrl;
  }
  const exp = Math.floor(Date.now() / 1000) + expiresIn;
  const q = new URLSearchParams({ exp: String(exp), sig: signLocal("get", bucket, path, exp) });
  if (opts.download) q.set("download", opts.download);
  return `/api/files/${bucket}/${path.split("/").map(encodeURIComponent).join("/")}?${q}`;
}

export async function signedReadUrls(bucket: Bucket, paths: string[], expiresIn = 600): Promise<Record<string, string>> {
  const out: Record<string, string> = {};
  if (!paths.length) return out;
  if (storageDriver() === "supabase") {
    const { data, error } = await supabase().storage.from(bucket).createSignedUrls(paths, expiresIn);
    if (error) throw new Error(`Falha ao gerar links: ${error.message}`);
    for (const d of data ?? []) if (d.path && d.signedUrl) out[d.path] = d.signedUrl;
    return out;
  }
  for (const p of paths) out[p] = await signedReadUrl(bucket, p, { expiresIn });
  return out;
}

/** Destino de upload direto do navegador (evita o limite de corpo das funções da Vercel). */
export async function createUploadTarget(bucket: Bucket, path: string): Promise<UploadTarget> {
  if (storageDriver() === "supabase") {
    const { data, error } = await supabase().storage.from(bucket).createSignedUploadUrl(path);
    if (error || !data) throw new Error(`Falha ao preparar upload: ${error?.message}`);
    return { method: "supabase", signedUrl: data.signedUrl, token: data.token, path };
  }
  const exp = Math.floor(Date.now() / 1000) + 900;
  const q = new URLSearchParams({ bucket, path, exp: String(exp), sig: signLocal("put", bucket, path, exp) });
  if (storageDriver() === "database") return { method: "chunked", url: `/api/files/upload?${q}`, path, chunkSize: DB_CHUNK };
  return { method: "local", url: `/api/files/upload?${q}`, path };
}

export async function dbFileMeta(bucket: string, path: string) {
  const [r] = await sql()`select content_type, size, parts from app_files where bucket = ${bucket} and path = ${path}`;
  return r ? { contentType: r.content_type as string, size: Number(r.size), parts: Number(r.parts) } : null;
}

export async function dbFilePart(bucket: string, path: string, part: number): Promise<Buffer> {
  const [r] = await sql()`select data from app_file_parts where bucket = ${bucket} and path = ${path} and part = ${part}`;
  if (!r) throw new Error("Parte do arquivo não encontrada.");
  return Buffer.from(r.data as Uint8Array);
}

/**
 * Recebe uma parte de um upload em partes (driver "database"). As partes chegam em ordem;
 * a última grava os metadados e torna o arquivo visível. Não sobrescreve arquivo existente.
 */
export async function putDbPart(bucket: Bucket, path: string, part: number, total: number, data: Uint8Array, contentType: string) {
  if (!Number.isInteger(part) || !Number.isInteger(total) || total < 1 || part < 0 || part >= total) throw new Error("Parte inválida.");
  if (total > Math.ceil(MAX_OBJECT_BYTES / DB_CHUNK)) throw new Error("Arquivo muito grande.");
  if (data.length > DB_CHUNK + 1024) throw new Error("Parte muito grande.");
  await sql().begin(async (t) => {
    const [exists] = await t`select 1 from app_files where bucket = ${bucket} and path = ${path}`;
    if (exists) throw new Error("Arquivo já existe.");
    if (part === 0) await t`delete from app_file_parts where bucket = ${bucket} and path = ${path}`;
    await t`insert into app_file_parts (bucket, path, part, data) values (${bucket}, ${path}, ${part}, ${Buffer.from(data)})
            on conflict (bucket, path, part) do update set data = excluded.data`;
    if (part === total - 1) {
      const [agg] = await t`select count(*)::int n, coalesce(sum(length(data)), 0)::bigint size
                            from app_file_parts where bucket = ${bucket} and path = ${path}`;
      if (Number(agg.n) !== total) throw new Error("Upload incompleto: partes faltando.");
      if (Number(agg.size) > MAX_OBJECT_BYTES) throw new Error("Arquivo muito grande.");
      await t`insert into app_files (bucket, path, content_type, size, parts)
              values (${bucket}, ${path}, ${contentType}, ${agg.size}, ${total})`;
    }
  });
}

export function localFilePath(bucket: Bucket, path: string) {
  return localPath(bucket, path);
}

export function joinPath(...parts: string[]) {
  return join(...parts).split(sep).join("/");
}
