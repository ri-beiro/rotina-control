import { autoMeasures, ensureCurrentWeek, getWeek, listWeeks, weekRows } from "@/lib/server/weekly";
import { str, type SP } from "@/lib/server/params";
import { isISODate, startOfWeek, todayISO } from "@/lib/domain/dates";
import { WeeklyView } from "@/components/weekly/weekly-view";

export const metadata = { title: "Acompanhamento semanal" };

export default async function WeeklyPage({ searchParams }: { searchParams: Promise<SP> }) {
  const sp = await searchParams;
  const current = await ensureCurrentWeek();
  const raw = str(sp, "semana");
  const week = raw && isISODate(raw) ? startOfWeek(raw) : current;
  const compareRaw = str(sp, "comparar");
  const compare = compareRaw && isISODate(compareRaw) ? startOfWeek(compareRaw) : null;
  const [exists, rows, auto, weeks, compareRows] = await Promise.all([
    getWeek(week),
    weekRows(week),
    autoMeasures(week),
    listWeeks(),
    compare ? weekRows(compare) : Promise.resolve([]),
  ]);
  return (
    <WeeklyView
      week={week}
      currentWeek={current}
      today={todayISO()}
      exists={!!exists}
      rows={JSON.parse(JSON.stringify(rows))}
      auto={auto}
      weeks={JSON.parse(JSON.stringify(weeks))}
      compare={compare}
      compareRows={JSON.parse(JSON.stringify(compareRows))}
      openId={str(sp, "tema") ?? null}
    />
  );
}
