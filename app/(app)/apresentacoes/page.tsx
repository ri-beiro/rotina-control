import { listPresentations } from "@/lib/server/presentations";
import { listWeeks } from "@/lib/server/weekly";
import { loadSettings } from "@/lib/server/lookups";
import { startOfMonth, startOfWeek, todayISO } from "@/lib/domain/dates";
import { PresentationsHome } from "@/components/presentations/presentations-home";

export const metadata = { title: "Apresentações" };

export default async function PresentationsPage() {
  const today = todayISO();
  const [list, weeks, settings] = await Promise.all([listPresentations(), listWeeks(), loadSettings()]);
  const template = ((settings.presentation_template as { slides?: string[] })?.slides ?? []) as string[];
  return (
    <PresentationsHome
      items={JSON.parse(JSON.stringify(list))}
      weeks={weeks.map((w) => String(w.week_start instanceof Date ? w.week_start.toISOString() : w.week_start).slice(0, 10))}
      defaults={{ week: startOfWeek(today), month: startOfMonth(today).slice(0, 7), today }}
      template={template}
    />
  );
}
