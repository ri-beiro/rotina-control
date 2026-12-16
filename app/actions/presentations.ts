"use server";
import { revalidatePath } from "next/cache";
import { z } from "zod";
import { runAction } from "@/lib/server/action";
import { enforceRateLimit } from "@/lib/server/rate-limit";
import {
  addSlide, createPresentation, deletePresentation, deleteSlide, exportDownloadUrl, renamePresentation,
  reorderSlides, resetSlide, saveSlide, setSlideHidden,
} from "@/lib/server/presentations";
import { exportPresentation } from "@/lib/server/presentation-export";
import { listEvidence } from "@/lib/server/evidence-list";

const uuid = z.string().uuid();
const refresh = (id?: string) => {
  revalidatePath("/apresentacoes");
  if (id) revalidatePath(`/apresentacoes/${id}`);
};

export async function createPresentationAction(input: unknown) {
  return runAction("presentations:create", async () => {
    const r = await createPresentation(input);
    refresh();
    return r;
  });
}
export async function saveSlideAction(presentationId: string, slideId: string, content: unknown) {
  return runAction("presentations:slide", async () => {
    await saveSlide(uuid.parse(slideId), { content });
    refresh(uuid.parse(presentationId));
  });
}
export async function setSlideHiddenAction(presentationId: string, slideId: string, hidden: boolean) {
  return runAction("presentations:slide", async () => {
    await setSlideHidden(uuid.parse(slideId), hidden === true);
    refresh(uuid.parse(presentationId));
  });
}
export async function reorderSlidesAction(presentationId: string, ids: string[]) {
  return runAction("presentations:reorder", async () => {
    await reorderSlides(uuid.parse(presentationId), ids);
    refresh(presentationId);
  });
}
export async function addSlideAction(presentationId: string, layout: string, afterSlideId: string | null) {
  return runAction("presentations:add", async () => {
    const r = await addSlide(uuid.parse(presentationId), layout, afterSlideId ? uuid.parse(afterSlideId) : null);
    refresh(presentationId);
    return r;
  });
}
export async function deleteSlideAction(presentationId: string, slideId: string) {
  return runAction("presentations:delete-slide", async () => {
    await deleteSlide(uuid.parse(slideId));
    refresh(uuid.parse(presentationId));
  });
}
export async function resetSlideAction(presentationId: string, slideId: string) {
  return runAction("presentations:reset", async () => {
    await resetSlide(uuid.parse(slideId));
    refresh(uuid.parse(presentationId));
  });
}
export async function renamePresentationAction(id: string, title: string) {
  return runAction("presentations:rename", async () => {
    await renamePresentation(uuid.parse(id), title);
    refresh(id);
  });
}
export async function deletePresentationAction(id: string, deleted: boolean) {
  return runAction("presentations:delete", async () => {
    await deletePresentation(uuid.parse(id), deleted === true);
    refresh(id);
  });
}
export async function exportPresentationAction(id: string, format: string) {
  return runAction("presentations:export", async () => {
    // exportação é custosa: limite próprio, além do limite geral de escrita
    await enforceRateLimit("export", 6);
    const r = await exportPresentation(uuid.parse(id), z.enum(["pdf", "pptx"]).parse(format));
    refresh(id);
    return r;
  });
}
export async function exportDownloadAction(exportId: string) {
  return runAction("presentations:download", async () => exportDownloadUrl(uuid.parse(exportId)), { rateLimit: false });
}
/** Busca de evidências (imagens) para inserir nos slides. */
export async function searchEvidenceForSlidesAction(q: string, front?: string) {
  return runAction("presentations:evidence", async () => {
    const r = await listEvidence({ q: q.slice(0, 100) || undefined, front: front as never, page: 1, pageSize: 120 });
    return r.rows.filter((e) => String(e.mime_type ?? "").startsWith("image/") && e.storage_path).slice(0, 40).map((e) => ({
      evidenceId: e.id as string, title: e.title as string, caption: (e.caption as string) ?? "", date: String(e.taken_on).slice(0, 10),
      result: String(e.description ?? "").slice(0, 200), path: e.storage_path as string, thumb: e.thumbnail_path as string | null,
      mime: e.mime_type as string | null, width: e.width as number | null, height: e.height as number | null, thumbUrl: e.thumbUrl as string | null,
    }));
  }, { rateLimit: false });
}
