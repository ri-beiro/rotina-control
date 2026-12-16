import { sql } from "@/lib/server/db";
import { loadSettings } from "@/lib/server/lookups";
import { env, storageDriver } from "@/lib/server/env";
import { nationalHolidays } from "@/lib/domain/dates";
import { todayISO } from "@/lib/domain/dates";
import { SettingsView } from "@/components/settings/settings-view";

export const metadata = { title: "Configurações" };

export default async function SettingsPage() {
  const s = sql();
  const [settings, themes, templates] = await Promise.all([
    loadSettings(),
    s`select t.id, t.number, t.name, t.expected_info, t.measure_type, t.active, t.auto_source, f.code as front_code
        from themes t join fronts f on f.id = t.front_id order by t.number`,
    s`select * from daily_routine_templates where valid_to is null order by sort_order, start_time nulls last`,
  ]);
  const e = env();
  const year = Number(todayISO().slice(0, 4));
  const status = {
    storage: storageDriver(),
    access: e.ALLOW_PUBLIC_ACCESS === "true" ? "publico" : e.ACCESS_PASSWORD && e.ACCESS_SECRET ? "senha" : "sem_configuracao",
    production: process.env.NODE_ENV === "production",
  };
  return (
    <SettingsView
      settings={JSON.parse(JSON.stringify(settings))}
      themes={JSON.parse(JSON.stringify(themes))}
      templates={JSON.parse(JSON.stringify(templates))}
      national={[...nationalHolidays(year), ...nationalHolidays(year + 1)]}
      status={status}
    />
  );
}
