import { ensureEntries, entriesForDate, routineHistory } from "@/lib/server/routine";
import { ensureCurrentWeek, weekRows } from "@/lib/server/weekly";
import { str, type SP } from "@/lib/server/params";
import { sql } from "@/lib/server/db";
import { addDays, isISODate, startOfWeek, todayISO } from "@/lib/domain/dates";
import { RoutineView } from "@/components/routine/routine-view";

export const metadata = { title: "Rotina diária" };

export default async function RoutinePage({ searchParams }: { searchParams: Promise<SP> }) {
  const sp = await searchParams;
  const today = todayISO();
  const raw = str(sp, "data");
  const date = raw && isISODate(raw) ? raw : today;
  await ensureEntries(date);
  await ensureCurrentWeek();
  const [entries, history, week, actions] = await Promise.all([
    entriesForDate(date),
    routineHistory(addDays(today, -20), today),
    weekRows(startOfWeek(date)),
    sql()`select id, code, title from action_plans where deleted_at is null and status <> 'concluida' order by opened_on desc limit 200`,
  ]);
  return (
    <RoutineView
      date={date}
      today={today}
      entries={JSON.parse(JSON.stringify(entries))}
      history={JSON.parse(JSON.stringify(history))}
      weekThemes={week.map((w) => ({ id: w.id, label: `${w.theme_number}. ${w.theme_name}` }))}
      openActions={JSON.parse(JSON.stringify(actions))}
    />
  );
}
