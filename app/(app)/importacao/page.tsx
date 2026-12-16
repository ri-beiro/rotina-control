import { getRun, listRuns, OPTION_TARGETS } from "@/lib/server/importer/run";
import { TARGETS } from "@/lib/server/importer/targets";
import { str, type SP } from "@/lib/server/params";
import { ImportView } from "@/components/import/import-view";

export const metadata = { title: "Importação de dados" };

export default async function ImportPage({ searchParams }: { searchParams: Promise<SP> }) {
  const sp = await searchParams;
  const id = str(sp, "execucao");
  const [runs, current] = await Promise.all([listRuns(), id && /^[0-9a-f-]{36}$/i.test(id) ? getRun(id) : Promise.resolve(null)]);
  return (
    <ImportView
      runs={JSON.parse(JSON.stringify(runs))}
      current={current ? JSON.parse(JSON.stringify(current)) : null}
      targets={TARGETS.map((t) => ({ key: t.key, label: t.label, description: t.description, fields: t.fields.map((f) => ({ key: f.key, label: f.label, required: !!f.required, computed: !!f.computed })) }))}
      optionTargets={OPTION_TARGETS}
    />
  );
}
