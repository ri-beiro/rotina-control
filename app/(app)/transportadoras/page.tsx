import { carrierSummary, pendingFull } from "@/lib/server/carriers";
import { listRecords } from "@/lib/server/resources";
import { listParams, str, type SP } from "@/lib/server/params";
import { CarriersView } from "@/components/carriers/carriers-view";

export const metadata = { title: "Transportadoras" };

export default async function CarriersPage({ searchParams }: { searchParams: Promise<SP> }) {
  const sp = await searchParams;
  const tab = str(sp, "aba") ?? "pendencias";
  const [items, summary, registry] = await Promise.all([
    pendingFull(),
    carrierSummary(),
    tab === "cadastro" ? listRecords("carriers", { ...listParams(sp), sort: str(sp, "sort") ?? "name", dir: str(sp, "dir") === "desc" ? "desc" : "asc" }) : Promise.resolve(null),
  ]);
  return <CarriersView tab={tab} items={JSON.parse(JSON.stringify(items))} summary={summary} registry={registry ? JSON.parse(JSON.stringify(registry)) : null} />;
}
