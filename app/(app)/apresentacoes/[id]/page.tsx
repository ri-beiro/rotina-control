import { notFound } from "next/navigation";
import { getPresentation } from "@/lib/server/presentations";
import { signedReadUrls } from "@/lib/server/storage";
import { PresentationEditor } from "@/components/presentations/presentation-editor";

export const metadata = { title: "Editor de apresentação" };

export default async function PresentationPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  if (!/^[0-9a-f-]{36}$/i.test(id)) notFound();
  const p = await getPresentation(id);
  if (!p) notFound();
  // URLs temporárias das imagens usadas nos slides e das candidatas do período
  const imgs = [...p.slides.flatMap((s) => s.content.images), ...p.evidencePool.filter((e) => e.kind === "imagem")];
  const paths = [...new Set(imgs.map((i) => i.thumb ?? i.path).concat(imgs.map((i) => i.path)).filter(Boolean) as string[])];
  const urls = await signedReadUrls("evidencias", paths, 3600);
  const imageUrls: Record<string, string | null> = {};
  const thumbUrls: Record<string, string | null> = {};
  for (const i of imgs) {
    imageUrls[i.evidenceId] = i.path ? urls[i.path] ?? null : null;
    thumbUrls[i.evidenceId] = (i.thumb && urls[i.thumb]) || imageUrls[i.evidenceId];
  }
  return (
    <PresentationEditor
      data={JSON.parse(JSON.stringify({ ...p, evidencePool: p.evidencePool.filter((e) => e.kind === "imagem") }))}
      imageUrls={imageUrls}
      thumbUrls={thumbUrls}
    />
  );
}
