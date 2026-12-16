import { listRecords } from "@/lib/server/resources";
import { frontParam, listParams, str, type SP } from "@/lib/server/params";
import { addDays, endOfMonth, startOfMonth, startOfWeek, todayISO } from "@/lib/domain/dates";
import { ScheduleView } from "@/components/schedule/schedule-view";

export const metadata = { title: "Cronograma mensal" };

export default async function SchedulePage({ searchParams }: { searchParams: Promise<SP> }) {
  const sp = await searchParams;
  const today = todayISO();
  const view = str(sp, "visao") ?? "mes";
  const m = str(sp, "mes");
  const month = m && /^\d{4}-\d{2}$/.test(m) ? `${m}-01` : startOfMonth(today);
  const w = str(sp, "semana");
  const week = w && /^\d{4}-\d{2}-\d{2}$/.test(w) ? startOfWeek(w) : startOfWeek(today);
  const front = frontParam(sp);
  const range = view === "semana" ? { from: week, to: addDays(week, 6) } : { from: startOfWeek(month), to: addDays(startOfWeek(endOfMonth(month)), 6) };
  const [items, list] = await Promise.all([
    listRecords("schedule", { ...range, front, pageSize: 200, sort: "planned_date", dir: "asc" }),
    view === "lista" ? listRecords("schedule", { ...listParams(sp), sort: str(sp, "sort") ?? "planned_date", dir: str(sp, "dir") === "desc" ? "desc" : "asc" }) : Promise.resolve(null),
  ]);
  return <ScheduleView view={view} month={month} week={week} today={today} items={JSON.parse(JSON.stringify(items.rows))} list={list ? JSON.parse(JSON.stringify(list)) : null} />;
}
