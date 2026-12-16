import "server-only";
import { sql } from "./db";
import { withUrls, type EvidenceView } from "./evidence";
import type { FrontCode } from "@/lib/domain/labels";

export interface EvidenceFilters {
  q?: string; front?: FrontCode; theme?: string; type?: string; album?: string; from?: string; to?: string;
  trash?: boolean; linked?: "com" | "sem"; page?: number; pageSize?: number;
}

export async function listEvidence(f: EvidenceFilters) {
  const s = sql();
  const conds = [f.trash ? s`e.deleted_at is not null` : s`e.deleted_at is null`];
  if (f.q?.trim()) {
    const like = `%${f.q.trim()}%`;
    conds.push(s`(f_unaccent(e.title) ilike f_unaccent(${like}) or f_unaccent(coalesce(e.caption, '')) ilike f_unaccent(${like})
                  or f_unaccent(coalesce(e.description, '')) ilike f_unaccent(${like}) or f_unaccent(coalesce(e.original_name, '')) ilike f_unaccent(${like}))`);
  }
  if (f.front) conds.push(s`e.front_id = (select id from fronts where code = ${f.front})`);
  if (f.theme) conds.push(s`e.theme_id = ${f.theme}`);
  if (f.type) conds.push(s`e.evidence_type = ${f.type}`);
  if (f.album) conds.push(s`exists (select 1 from evidence_album_items ai where ai.album_id = ${f.album} and ai.evidence_id = e.id)`);
  if (f.from) conds.push(s`e.taken_on >= ${f.from}`);
  if (f.to) conds.push(s`e.taken_on <= ${f.to}`);
  if (f.linked === "com") conds.push(s`exists (select 1 from record_evidence re where re.evidence_id = e.id)`);
  if (f.linked === "sem") conds.push(s`not exists (select 1 from record_evidence re where re.evidence_id = e.id)`);
  const where = conds.reduce((a, b) => s`${a} and ${b}`);
  const pageSize = Math.min(f.pageSize ?? 48, 120);
  const page = Math.max(1, f.page ?? 1);
  const rows = await s`
    select e.*, fr.code as front_code,
           (select number || '. ' || name from themes th where th.id = e.theme_id) as theme_label,
           (select count(*) from record_evidence x where x.evidence_id = e.id) as link_count,
           count(*) over() as total_count
      from evidence_files e left join fronts fr on fr.id = e.front_id
     where ${where}
     order by ${f.album ? s`(select sort_order from evidence_album_items ai where ai.album_id = ${f.album} and ai.evidence_id = e.id),` : s``} e.taken_on desc, e.created_at desc
     limit ${pageSize} offset ${(page - 1) * pageSize}`;
  const total = rows.length ? Number(rows[0].total_count) : 0;
  return { rows: (await withUrls(rows as unknown as EvidenceView[])) as EvidenceView[], total, page, pageSize };
}

export async function listAlbums() {
  const s = sql();
  const rows = await s`
    select a.id, a.name, a.kind, a.description, a.front_id, a.cover_evidence_id, a.created_at,
           (select code from fronts f where f.id = a.front_id) as front_code,
           (select count(*) from evidence_album_items i join evidence_files e on e.id = i.evidence_id where i.album_id = a.id and e.deleted_at is null) as item_count,
           c.storage_path, c.thumbnail_path, c.mime_type
      from evidence_albums a
      left join evidence_files c on c.id = coalesce(a.cover_evidence_id,
        (select i.evidence_id from evidence_album_items i join evidence_files e on e.id = i.evidence_id
          where i.album_id = a.id and e.deleted_at is null and (e.thumbnail_path is not null or e.mime_type like 'image/%') order by i.sort_order limit 1))
     where a.deleted_at is null
     order by a.created_at desc`;
  return withUrls(rows as unknown as { storage_path: string | null; thumbnail_path: string | null; mime_type: string | null }[]);
}

export async function evidenceStats() {
  const [r] = await sql()`
    select count(*) filter (where deleted_at is null) as total,
           count(*) filter (where deleted_at is not null) as trashed,
           coalesce(sum(size_bytes) filter (where deleted_at is null), 0) as bytes,
           count(*) filter (where deleted_at is null and not exists (select 1 from record_evidence re where re.evidence_id = evidence_files.id)) as unlinked
      from evidence_files`;
  return { total: Number(r.total), trashed: Number(r.trashed), bytes: Number(r.bytes), unlinked: Number(r.unlinked) };
}
