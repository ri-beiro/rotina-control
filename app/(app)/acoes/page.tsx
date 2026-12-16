import { listActionRows } from "@/lib/server/action-plan";
import { todayISO } from "@/lib/domain/dates";
import { ActionsView } from "@/components/actions/actions-view";

export const metadata = { title: "Plano de ação" };

export default async function ActionsPage() {
  const rows = await listActionRows();
  return <ActionsView rows={JSON.parse(JSON.stringify(rows))} today={todayISO()} />;
}
