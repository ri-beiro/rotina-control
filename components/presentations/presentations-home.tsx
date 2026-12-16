"use client";
import * as React from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import { Presentation, Sparkles, Trash2, FileDown, ExternalLink } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Card, CardBody, CardHeader } from "@/components/ui/card";
import { Checkbox, Input, Label, Select } from "@/components/ui/input";
import { FrontBadge, Badge } from "@/components/ui/badge";
import { EmptyState } from "@/components/ui/empty";
import { PageHeader } from "@/components/app/page-header";
import { useConfirm } from "@/components/app/confirm";
import { createPresentationAction, deletePresentationAction } from "@/app/actions/presentations";
import { SLIDE_KEYS, SLIDE_KEY_LABELS } from "@/lib/presentations/model";
import { FRONTS } from "@/lib/domain/labels";
import { formatDateBR, formatDateTimeBR, formatWeekRange, startOfWeek } from "@/lib/domain/dates";
import { cn } from "@/lib/utils";

interface Item {
  id: string; kind: "semanal" | "mensal" | "personalizada"; title: string; period_start: string; period_end: string; fronts: string[];
  filters: { periodLabel?: string }; created_at: string; visible_slides: number; exports: number; last_export: string | null;
}

const KINDS = [
  { value: "semanal", label: "Semanal" },
  { value: "mensal", label: "Mensal" },
  { value: "personalizada", label: "Período personalizado" },
] as const;

const FRONT_SLIDES: Record<string, string> = {
  seguranca: "seguranca", evidencias_seguranca: "seguranca", qualidade: "qualidade", evidencias_qualidade: "qualidade", canhotos: "canhotos", evidencias_canhotos: "canhotos",
};

export function PresentationsHome({ items, weeks, defaults, template }: { items: Item[]; weeks: string[]; defaults: { week: string; month: string; today: string }; template: string[] }) {
  const router = useRouter();
  const confirm = useConfirm();
  const [kind, setKind] = React.useState<Item["kind"]>("semanal");
  const [week, setWeek] = React.useState(weeks.includes(defaults.week) ? defaults.week : weeks[0] ?? defaults.week);
  const [month, setMonth] = React.useState(defaults.month);
  const [from, setFrom] = React.useState("");
  const [to, setTo] = React.useState("");
  const [fronts, setFronts] = React.useState<string[]>(FRONTS.map((f) => f.value));
  const [slides, setSlides] = React.useState<string[]>(template.length ? template : [...SLIDE_KEYS]);
  const [title, setTitle] = React.useState("");
  const [errors, setErrors] = React.useState<Record<string, string[]>>({});
  const [busy, setBusy] = React.useState(false);

  const weekOptions = React.useMemo(() => [...new Set([defaults.week, ...weeks])].sort().reverse(), [weeks, defaults.week]);
  const toggle = (list: string[], v: string) => (list.includes(v) ? list.filter((x) => x !== v) : [...list, v]);
  const applicable = (k: string) => !FRONT_SLIDES[k] || fronts.includes(FRONT_SLIDES[k]);

  const generate = async () => {
    setBusy(true);
    setErrors({});
    const r = await createPresentationAction({ kind, week, month, from, to, fronts, slides: slides.filter(applicable), title: title || undefined });
    setBusy(false);
    if (!r.ok) {
      setErrors(r.fieldErrors ?? {});
      toast.error(r.error);
      return;
    }
    toast.success("Apresentação gerada com os dados atuais. O snapshot foi salvo.");
    router.push(`/apresentacoes/${r.data.id}`);
  };

  const remove = async (it: Item) => {
    if (!(await confirm({ title: "Excluir apresentação?", description: `"${it.title}" sairá do histórico. Os arquivos exportados continuam armazenados.`, confirmLabel: "Excluir" }))) return;
    const r = await deletePresentationAction(it.id, true);
    if (!r.ok) return toast.error(r.error);
    toast.success("Apresentação excluída.", { action: { label: "Desfazer", onClick: async () => { await deletePresentationAction(it.id, false); router.refresh(); } } });
    router.refresh();
  };

  const err = (k: string) => errors[k]?.[0];

  return (
    <div>
      <PageHeader title="Apresentações" description="Gere apresentações executivas a partir dos dados registrados. Cada geração salva um snapshot imutável dos dados utilizados." />
      <div className="grid grid-cols-1 gap-5 xl:grid-cols-[minmax(0,440px)_minmax(0,1fr)]">
        <Card>
          <CardHeader title="Nova apresentação" description="Escolha o período, as frentes e os slides." />
          <CardBody className="space-y-4">
            <div>
              <Label>Tipo</Label>
              <div className="mt-1.5 grid grid-cols-3 gap-1 rounded-lg bg-muted p-1 text-center" role="radiogroup" aria-label="Tipo de apresentação">
                {KINDS.map((k) => (
                  <button key={k.value} type="button" role="radio" aria-checked={kind === k.value} onClick={() => setKind(k.value)}
                    className={cn("rounded-md px-2 py-1.5 text-[13px] font-medium cursor-pointer", kind === k.value ? "bg-white text-brand shadow-sm" : "text-ink-muted hover:text-ink")}>
                    {k.label}
                  </button>
                ))}
              </div>
            </div>
            {kind === "semanal" && (
              <div className="grid gap-3 sm:grid-cols-[1.3fr_1fr]">
                <div>
                  <Label htmlFor="p-week">Semana</Label>
                  <Select id="p-week" value={week} onChange={(e) => setWeek(e.target.value)}>
                    {weekOptions.map((w) => <option key={w} value={w}>{formatWeekRange(w)}{weeks.includes(w) ? "" : " (sem temas)"}</option>)}
                  </Select>
                </div>
                <div>
                  <Label htmlFor="p-week-any">Ou qualquer data da semana</Label>
                  <Input id="p-week-any" type="date" onChange={(e) => e.target.value && setWeek(startOfWeek(e.target.value))} />
                </div>
                {err("week") && <p className="text-xs text-danger sm:col-span-2">{err("week")}</p>}
              </div>
            )}
            {kind === "mensal" && (
              <div>
                <Label htmlFor="p-month">Mês</Label>
                <Input id="p-month" type="month" value={month} onChange={(e) => setMonth(e.target.value)} />
                {err("month") && <p className="mt-1 text-xs text-danger">{err("month")}</p>}
              </div>
            )}
            {kind === "personalizada" && (
              <div className="grid gap-3 sm:grid-cols-2">
                <div>
                  <Label htmlFor="p-from">Data inicial</Label>
                  <Input id="p-from" type="date" value={from} onChange={(e) => setFrom(e.target.value)} aria-invalid={!!err("from")} />
                  {err("from") && <p className="mt-1 text-xs text-danger">{err("from")}</p>}
                </div>
                <div>
                  <Label htmlFor="p-to">Data final</Label>
                  <Input id="p-to" type="date" value={to} onChange={(e) => setTo(e.target.value)} aria-invalid={!!err("to")} />
                  {err("to") && <p className="mt-1 text-xs text-danger">{err("to")}</p>}
                </div>
              </div>
            )}
            <div>
              <div className="flex items-center justify-between">
                <Label>Frentes</Label>
                <button type="button" className="text-xs font-medium text-brand hover:underline cursor-pointer" onClick={() => setFronts(FRONTS.map((f) => f.value))}>Todas as frentes</button>
              </div>
              <div className="mt-1.5 flex flex-wrap gap-3">
                {FRONTS.map((f) => (
                  <label key={f.value} className="flex items-center gap-2 text-sm">
                    <Checkbox checked={fronts.includes(f.value)} onChange={() => setFronts(toggle(fronts, f.value))} /> Apenas {f.label}
                  </label>
                ))}
              </div>
              {err("fronts") && <p className="mt-1 text-xs text-danger">{err("fronts")}</p>}
            </div>
            <div>
              <Label>Slides</Label>
              <div className="mt-1.5 grid grid-cols-1 gap-x-3 gap-y-1.5 sm:grid-cols-2">
                {SLIDE_KEYS.map((k, i) => (
                  <label key={k} className={cn("flex items-center gap-2 text-[13px]", !applicable(k) && "text-ink-subtle")}>
                    <Checkbox checked={slides.includes(k) && applicable(k)} disabled={!applicable(k)} onChange={() => setSlides(toggle(slides, k))} />
                    <span className="tabular text-ink-subtle">{i + 1}.</span> {SLIDE_KEY_LABELS[k]}
                  </label>
                ))}
              </div>
            </div>
            <div>
              <Label htmlFor="p-title">Título (opcional)</Label>
              <Input id="p-title" value={title} maxLength={120} onChange={(e) => setTitle(e.target.value)} placeholder="Ex.: Apresentação semanal · Operação" />
            </div>
            <Button className="w-full" onClick={generate} disabled={busy || !fronts.length || !slides.some(applicable)}>
              <Sparkles className="size-4" /> {busy ? "Gerando…" : "Gerar apresentação"}
            </Button>
          </CardBody>
        </Card>

        <Card>
          <CardHeader title="Histórico de apresentações" description="Apresentações geradas, com período, filtros e arquivos exportados." />
          {items.length === 0 ? (
            <EmptyState icon={Presentation} title="Nenhuma apresentação gerada" description="Gere a primeira apresentação ao lado. Ela ficará salva aqui com o snapshot dos dados." />
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-sm">
                <thead className="border-b border-line bg-muted/50 text-left text-xs font-medium text-ink-muted">
                  <tr><th className="px-4 py-2.5">Apresentação</th><th className="px-3 py-2.5">Período</th><th className="px-3 py-2.5">Frentes</th><th className="px-3 py-2.5 text-right">Slides</th><th className="px-3 py-2.5" /></tr>
                </thead>
                <tbody className="divide-y divide-line">
                  {items.map((it) => (
                    <tr key={it.id} className="hover:bg-muted/40">
                      <td className="px-4 py-2.5">
                        <Link href={`/apresentacoes/${it.id}`} className="font-medium text-ink hover:text-brand">{it.title}</Link>
                        <div className="mt-0.5 flex items-center gap-1.5 text-xs text-ink-muted">
                          <Badge tone="brand">{KINDS.find((k) => k.value === it.kind)?.label}</Badge>
                          {Number(it.exports) > 0 && <span className="inline-flex items-center gap-1"><FileDown className="size-3" />{it.exports} exportação(ões)</span>}
                        </div>
                      </td>
                      <td className="px-3 py-2.5 text-[13px] text-ink-muted">
                        <div>{it.filters?.periodLabel ?? `${formatDateBR(it.period_start)} a ${formatDateBR(it.period_end)}`}</div>
                        <div className="text-xs text-ink-subtle">gerada em {formatDateTimeBR(it.created_at)}</div>
                      </td>
                      <td className="px-3 py-2.5"><div className="flex flex-wrap gap-1">{it.fronts.map((f) => <FrontBadge key={f} code={f} />)}</div></td>
                      <td className="px-3 py-2.5 text-right tabular">{it.visible_slides}</td>
                      <td className="px-3 py-2.5">
                        <div className="flex justify-end gap-1">
                          <Button size="sm" variant="ghost" asChild><Link href={`/apresentacoes/${it.id}`}><ExternalLink className="size-3.5" /> Abrir</Link></Button>
                          <Button size="icon" variant="ghost" aria-label="Excluir apresentação" onClick={() => remove(it)}><Trash2 className="size-4" /></Button>
                        </div>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </Card>
      </div>
    </div>
  );
}
