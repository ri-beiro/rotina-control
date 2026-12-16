"use server";
import { revalidatePath } from "next/cache";
import { z } from "zod";
import { runAction } from "@/lib/server/action";
import {
  createExternalEvidence, evidenceDownloadUrl, evidenceForRecord, evidenceLinks, evidencePreviewUrl, finalizeUpload,
  linkEvidence, prepareUpload, purgeEvidence, trashEvidence, unlinkEvidence, updateEvidenceMeta, withUrls,
  type EvidenceLink, type EvidenceMeta,
} from "@/lib/server/evidence";
import { sql, tx } from "@/lib/server/db";
import { UserError } from "@/lib/server/action";
import type { EvidenceFk } from "@/lib/resources/registry";

const uuid = z.string().uuid();
const refresh = () => revalidatePath("/", "layout");

export async function prepareUploadAction(input: Parameters<typeof prepareUpload>[0]) {
  return runAction("evidence:prepare", () => prepareUpload(input));
}
export async function finalizeUploadAction(input: Parameters<typeof finalizeUpload>[0]) {
  return runAction("evidence:finalize", async () => {
    const r = await finalizeUpload(input);
    refresh();
    return r;
  });
}
export async function createExternalEvidenceAction(input: Parameters<typeof createExternalEvidence>[0]) {
  return runAction("evidence:external", async () => {
    const r = await createExternalEvidence(input);
    refresh();
    return r;
  });
}
export async function linkEvidenceAction(evidenceId: string, link: EvidenceLink) {
  return runAction("evidence:link", async () => {
    await linkEvidence(uuid.parse(evidenceId), link);
    refresh();
  });
}
export async function unlinkEvidenceAction(evidenceId: string, link: EvidenceLink) {
  return runAction("evidence:unlink", async () => {
    await unlinkEvidence(uuid.parse(evidenceId), link);
    refresh();
  });
}
export async function updateEvidenceAction(evidenceId: string, meta: EvidenceMeta) {
  return runAction("evidence:update", async () => {
    await updateEvidenceMeta(uuid.parse(evidenceId), meta);
    refresh();
  });
}
export async function trashEvidenceAction(evidenceId: string, trashed: boolean) {
  return runAction("evidence:trash", async () => {
    await trashEvidence(uuid.parse(evidenceId), trashed);
    refresh();
  });
}
export async function purgeEvidenceAction(evidenceId: string) {
  return runAction("evidence:purge", async () => {
    await purgeEvidence(uuid.parse(evidenceId));
    refresh();
  });
}
export async function evidenceUrlAction(evidenceId: string, mode: "download" | "preview") {
  return runAction("evidence:url", () => (mode === "download" ? evidenceDownloadUrl(uuid.parse(evidenceId)) : evidencePreviewUrl(uuid.parse(evidenceId))), { rateLimit: false });
}
export async function evidenceLinksAction(evidenceId: string) {
  return runAction("evidence:links", () => evidenceLinks(uuid.parse(evidenceId)), { rateLimit: false });
}
export async function evidenceForRecordAction(fk: EvidenceFk, recordId: string) {
  return runAction("evidence:record", async () => JSON.parse(JSON.stringify(await evidenceForRecord(fk, uuid.parse(recordId)))), { rateLimit: false });
}

/** Busca de evidências existentes para vincular. */
export async function searchEvidenceAction(q: string) {
  return runAction("evidence:search", async () => {
    const like = `%${q.trim()}%`;
    const rows = await sql()`
      select id, title, taken_on, evidence_type from evidence_files
       where deleted_at is null and (f_unaccent(title) ilike f_unaccent(${like}) or f_unaccent(coalesce(caption, '')) ilike f_unaccent(${like}))
       order by taken_on desc limit 20`;
    return JSON.parse(JSON.stringify(rows)) as { id: string; title: string; taken_on: string; evidence_type: string }[];
  }, { rateLimit: false });
}

// ------------------------------------------------------------------ álbuns
const albumSchema = z.object({
  name: z.string().trim().min(1, "Informe o nome do álbum.").max(120),
  kind: z.enum(["inspecao", "treinamento", "campanha", "semana", "tema", "frente", "reuniao", "outro"]),
  description: z.string().trim().max(2000).nullable().optional(),
  front_id: z.string().uuid().nullable().optional(),
});

export async function saveAlbumAction(albumId: string | null, input: z.infer<typeof albumSchema>) {
  return runAction("album:save", async () => {
    const v = albumSchema.parse({ ...input, description: input.description || null, front_id: input.front_id || null });
    const r = await tx(async (t) =>
      albumId
        ? t`update evidence_albums set ${t(v)} where id = ${uuid.parse(albumId)} returning id`
        : t`insert into evidence_albums ${t(v)} returning id`,
    );
    if (!r.length) throw new UserError("Álbum não encontrado.");
    refresh();
    return { id: r[0].id as string };
  });
}

export async function deleteAlbumAction(albumId: string) {
  return runAction("album:delete", async () => {
    await tx((t) => t`update evidence_albums set deleted_at = now() where id = ${uuid.parse(albumId)}`);
    refresh();
  });
}

export async function albumItemsAction(albumId: string, evidenceIds: string[], op: "add" | "remove") {
  return runAction("album:items", async () => {
    const a = uuid.parse(albumId);
    const ids = z.array(uuid).max(200).parse(evidenceIds);
    await tx(async (t) => {
      for (const e of ids) {
        if (op === "add") {
          await t`insert into evidence_album_items (album_id, evidence_id, sort_order)
                  values (${a}, ${e}, (select coalesce(max(sort_order), 0) + 1 from evidence_album_items where album_id = ${a}))
                  on conflict do nothing`;
        } else {
          await t`delete from evidence_album_items where album_id = ${a} and evidence_id = ${e}`;
        }
      }
    });
    refresh();
  });
}

export async function setAlbumCoverAction(albumId: string, evidenceId: string) {
  return runAction("album:cover", async () => {
    await tx((t) => t`update evidence_albums set cover_evidence_id = ${uuid.parse(evidenceId)} where id = ${uuid.parse(albumId)}`);
    refresh();
  });
}

export async function evidenceDetailAction(evidenceId: string) {
  return runAction("evidence:detail", async () => {
    const id = uuid.parse(evidenceId);
    const s = sql();
    const [row] = await s`
      select e.*, (select code from fronts f where f.id = e.front_id) as front_code,
             (select number || '. ' || name from themes th where th.id = e.theme_id) as theme_label
        from evidence_files e where e.id = ${id}`;
    if (!row) throw new UserError("Evidência não encontrada.");
    const [withUrl] = await withUrls([row as never]);
    const [links, albums, history] = await Promise.all([
      evidenceLinks(id),
      s`select a.id, a.name from evidence_album_items i join evidence_albums a on a.id = i.album_id where i.evidence_id = ${id} and a.deleted_at is null order by a.name`,
      s`select id, at, actor, change_kind, changed_fields, old_data, new_data from audit_logs
         where (table_name = 'evidence_files' and record_id = ${id}) or (table_name = 'record_evidence' and (new_data->>'evidence_id' = ${id} or old_data->>'evidence_id' = ${id}))
         order by at desc limit 50`,
    ]);
    return JSON.parse(JSON.stringify({ evidence: withUrl, links, albums, history }));
  }, { rateLimit: false });
}
