import { evidenceStats, listAlbums, listEvidence } from "@/lib/server/evidence-list";
import { frontParam, periodParams, str, type SP } from "@/lib/server/params";
import { EvidenceCenter } from "@/components/evidence/evidence-center";

export const metadata = { title: "Central de evidências" };

const uuidRe = /^[0-9a-f-]{36}$/i;

export default async function EvidencePage({ searchParams }: { searchParams: Promise<SP> }) {
  const sp = await searchParams;
  const view = str(sp, "visao") ?? "galeria";
  const album = str(sp, "album");
  const theme = str(sp, "tema");
  const linked = str(sp, "vinculo");
  const page = Number(str(sp, "page") ?? 1);
  const [data, albums, stats] = await Promise.all([
    view === "albuns" ? Promise.resolve(null) : listEvidence({
      q: str(sp, "q"), front: frontParam(sp), theme: theme && uuidRe.test(theme) ? theme : undefined, type: str(sp, "tipo"),
      album: album && uuidRe.test(album) ? album : undefined, ...periodParams(sp), trash: view === "lixeira",
      linked: linked === "com" || linked === "sem" ? linked : undefined, page: Number.isFinite(page) ? page : 1,
      pageSize: view === "lista" ? 50 : 48,
    }),
    listAlbums(),
    evidenceStats(),
  ]);
  const open = str(sp, "evidencia");
  return <EvidenceCenter view={view} data={data ? JSON.parse(JSON.stringify(data)) : null} albums={JSON.parse(JSON.stringify(albums))} stats={stats} openId={open && uuidRe.test(open) ? open : null} />;
}
