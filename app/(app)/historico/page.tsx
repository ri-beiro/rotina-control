import { listAudit, listDeleted, TABLE_LABELS } from "@/lib/server/history";
import { frontParam, periodParams, str, type SP } from "@/lib/server/params";
import { HistoryView } from "@/components/history/history-view";

export const metadata = { title: "Histórico" };

export default async function HistoryPage({ searchParams }: { searchParams: Promise<SP> }) {
  const sp = await searchParams;
  const tab = str(sp, "aba") === "excluidos" ? "excluidos" : "auditoria";
  const page = Number(str(sp, "page") ?? 1);
  const [audit, deleted] = await Promise.all([
    tab === "auditoria" ? listAudit({ table: str(sp, "modulo"), kind: str(sp, "tipo"), q: str(sp, "q"), front: frontParam(sp), ...periodParams(sp), page: Number.isFinite(page) ? page : 1 }) : Promise.resolve(null),
    tab === "excluidos" ? listDeleted() : Promise.resolve(null),
  ]);
  return <HistoryView tab={tab} audit={audit ? JSON.parse(JSON.stringify(audit)) : null} deleted={deleted ? JSON.parse(JSON.stringify(deleted)) : null} tables={TABLE_LABELS} />;
}
