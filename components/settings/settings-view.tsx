"use client";
import * as React from "react";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import { Upload, RotateCcw, Plus, Pencil, Power, Download, ShieldCheck, ShieldAlert, Database, Save, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Badge, FrontBadge } from "@/components/ui/badge";
import { Card, CardHeader } from "@/components/ui/card";
import { Checkbox, Input, Label, Select, Textarea } from "@/components/ui/input";
import { Dialog, DialogContent, DialogFooter } from "@/components/ui/dialog";
import { useConfirm } from "@/components/app/confirm";
import { useLookups } from "@/components/app/lookups-context";
import { resetLogoAction, saveSettingAction, updateThemeAction, uploadLogoAction } from "@/app/actions/settings";
import { deactivateRoutineTemplateAction, saveRoutineTemplateAction } from "@/app/actions/routine";
import { describeRecurrence, type Recurrence } from "@/lib/domain/rules";
import { formatDateBR } from "@/lib/domain/dates";
import { cn } from "@/lib/utils";

/* eslint-disable @typescript-eslint/no-explicit-any */
type Settings = Record<string, any>;
interface Theme { id: string; number: number; name: string; expected_info: string | null; measure_type: string; active: boolean; auto_source: string | null; front_code: string }
interface Template { id: string; version: number; name: string; description: string | null; time_label: string; start_time: string | null; end_time: string | null; front_id: string | null; record_location: string | null; expected_delivery: string | null; recurrence: Recurrence; sort_order: number; valid_from: string }

const SECTIONS = [
  ["ambiente", "Ambiente e segurança"], ["identidade", "Identidade visual"], ["alertas", "Alertas e regras"], ["temas", "Temas semanais"],
  ["rotina", "Rotina diária"], ["listas", "Listas de opções"], ["feriados", "Feriados"], ["uploads", "Uploads"], ["backup", "Backup e recuperação"],
] as const;

const OPTION_LABELS: Record<string, string> = {
  incident_types: "Tipos de ocorrência", safety_training_categories: "Categorias de treinamento de segurança", quality_training_categories: "Categorias de treinamento de qualidade",
  inspection_areas: "Áreas de inspeção", contact_channels: "Canais de contato", document_types: "Tipos de documento de qualidade",
  defect_opening_status: "Status de abertura de defeitos", defect_closing_status: "Status de baixa de defeitos", frequencies: "Frequências",
};

async function save(key: string, value: unknown, msg = "Configuração salva.") {
  const r = await saveSettingAction(key, value);
  if (!r.ok) { toast.error(r.error); return false; }
  toast.success(msg);
  return true;
}

export function SettingsView({ settings, themes, templates, national, status }: {
  settings: Settings; themes: Theme[]; templates: Template[]; national: string[]; status: { storage: string; access: string; production: boolean };
}) {
  return (
    <div className="grid gap-6 lg:grid-cols-[220px_minmax(0,1fr)]">
      <nav aria-label="Seções das configurações" className="hidden lg:block">
        <ul className="sticky top-24 space-y-0.5 text-[13px]">
          {SECTIONS.map(([id, label]) => <li key={id}><a href={`#${id}`} className="block rounded-md px-3 py-1.5 text-ink-muted hover:bg-brand-50 hover:text-ink">{label}</a></li>)}
        </ul>
      </nav>
      <div className="space-y-6">
        <EnvStatus status={status} />
        <Branding branding={settings.branding ?? {}} />
        <Alerts settings={settings} />
        <Themes themes={themes} />
        <Templates templates={templates} />
        <Options options={settings.options ?? {}} />
        <Holidays holidays={settings.holidays ?? []} national={national} />
        <Uploads uploads={settings.uploads ?? {}} />
        <Backup />
      </div>
    </div>
  );
}

function Section({ id, title, description, children, action }: { id: string; title: string; description?: string; children: React.ReactNode; action?: React.ReactNode }) {
  return <Card id={id} className="scroll-mt-24"><CardHeader title={title} description={description} action={action} /><div className="px-5 pb-5">{children}</div></Card>;
}

function EnvStatus({ status }: { status: { storage: string; access: string; production: boolean } }) {
  const ok = status.access === "senha";
  return (
    <Section id="ambiente" title="Ambiente e segurança" description="Situação atual da implantação (sem exibir segredos)">
      <div className="grid gap-3 sm:grid-cols-3">
        <div className={cn("rounded-lg border p-3", ok ? "border-emerald-200 bg-success-bg" : "border-amber-200 bg-warning-bg")}>
          <p className="flex items-center gap-2 text-sm font-medium">{ok ? <ShieldCheck className="size-4 text-success" /> : <ShieldAlert className="size-4 text-warning" />}Controle de acesso</p>
          <p className="mt-1 text-xs text-ink-muted">
            {status.access === "senha" ? "Protegido por senha compartilhada (cookie assinado). Todos que conhecem a senha têm o mesmo acesso; as operações são registradas como \"sistema-local\"."
              : status.access === "publico" ? "Acesso público liberado (ALLOW_PUBLIC_ACCESS). Qualquer pessoa com o endereço consegue ver e alterar os dados: eles NÃO estão privados."
              : status.production ? "Senha não configurada: em produção o acesso fica bloqueado até definir ACCESS_PASSWORD e ACCESS_SECRET." : "Ambiente de desenvolvimento sem senha configurada."}
          </p>
        </div>
        <div className="rounded-lg border border-line p-3">
          <p className="flex items-center gap-2 text-sm font-medium"><Database className="size-4 text-brand" />Armazenamento de arquivos</p>
          <p className="mt-1 text-xs text-ink-muted">{status.storage === "supabase" ? "Supabase Storage (buckets privados, URLs assinadas temporárias)." : status.storage === "database" ? "Banco de dados Postgres (tabelas privadas, links assinados temporários)." : "Disco local do servidor (apenas desenvolvimento)."}</p>
        </div>
        <div className="rounded-lg border border-line p-3">
          <p className="text-sm font-medium">Banco de dados</p>
          <p className="mt-1 text-xs text-ink-muted">Acesso somente pelo servidor. RLS ativado sem políticas públicas; chaves privilegiadas nunca chegam ao navegador.</p>
        </div>
      </div>
    </Section>
  );
}

function Branding({ branding }: { branding: { logo_path?: string | null; app_title?: string } }) {
  const router = useRouter();
  const [title, setTitle] = React.useState(branding.app_title ?? "Gestão Integrada");
  const [busy, setBusy] = React.useState(false);
  const fileRef = React.useRef<HTMLInputElement>(null);
  const [v, setV] = React.useState(0);
  return (
    <Section id="identidade" title="Identidade visual" description="Logotipo exibido no menu, nas apresentações e nos PDFs. Use o logotipo oficial, sem alterações.">
      <div className="flex flex-wrap items-center gap-5">
        <div className="grid size-24 place-items-center rounded-lg border border-line bg-white p-2">
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src={branding.logo_path ? `/api/brand/logo?v=${v}` : "/brand/danone-logo.png"} alt="Logotipo atual" className="max-h-full max-w-full object-contain" />
        </div>
        <div className="space-y-2">
          <p className="text-sm">{branding.logo_path ? "Logotipo personalizado enviado." : "Usando o logotipo oficial da Danone incluído no sistema."}</p>
          <div className="flex flex-wrap gap-2">
            <input ref={fileRef} type="file" accept="image/png,image/jpeg,image/webp" hidden aria-label="Arquivo do logotipo" onChange={async (e) => {
              const f = e.target.files?.[0];
              if (!f) return;
              const fd = new FormData(); fd.set("logo", f);
              setBusy(true);
              const r = await uploadLogoAction(fd);
              setBusy(false);
              e.target.value = "";
              if (!r.ok) return toast.error(r.error);
              toast.success("Logotipo atualizado."); setV((x) => x + 1); router.refresh();
            }} />
            <Button size="sm" variant="secondary" loading={busy} onClick={() => fileRef.current?.click()}><Upload />Enviar logotipo</Button>
            {branding.logo_path && <Button size="sm" variant="ghost" onClick={async () => { const r = await resetLogoAction(); if (!r.ok) return toast.error(r.error); toast.success("Logotipo padrão restaurado."); router.refresh(); }}><RotateCcw />Usar o padrão</Button>}
          </div>
          <p className="text-xs text-ink-muted">PNG, JPEG ou WebP até 2 MB.</p>
        </div>
      </div>
      <form className="mt-5 flex flex-wrap items-end gap-2" onSubmit={async (e) => { e.preventDefault(); if (await save("branding", { app_title: title })) router.refresh(); }}>
        <div className="flex flex-col gap-1.5"><Label htmlFor="app-title">Nome do sistema</Label><Input id="app-title" className="w-72" value={title} onChange={(e) => setTitle(e.target.value)} maxLength={60} required /></div>
        <Button type="submit" variant="secondary"><Save />Salvar</Button>
      </form>
    </Section>
  );
}

function NumField({ id, label, value, onChange, help, suffix, allowEmpty }: { id: string; label: string; value: number | null | ""; onChange: (v: string) => void; help?: string; suffix?: string; allowEmpty?: boolean }) {
  return (
    <div className="flex flex-col gap-1.5">
      <Label htmlFor={id}>{label}</Label>
      <div className="flex items-center gap-2">
        <Input id={id} type="number" min={0} className="w-28" value={value ?? ""} onChange={(e) => onChange(e.target.value)} required={!allowEmpty} />
        {suffix && <span className="text-xs text-ink-muted">{suffix}</span>}
      </div>
      {help && <p className="text-xs text-ink-muted">{help}</p>}
    </div>
  );
}

function Alerts({ settings }: { settings: Settings }) {
  const router = useRouter();
  const [a, setA] = React.useState({ action_due_soon_days: 3, document_expiry_days: 30, carrier_no_return_days: 7, theme_stale_days: 7, ...(settings.alerts ?? {}) });
  const [c, setC] = React.useState<{ min_days_open: number | string | null; min_amount: number | string | null }>({ min_days_open: 60, min_amount: null, ...(settings.carrier_critical_rule ?? {}) });
  const [ind, setInd] = React.useState({ weekly_attention_below_percent: 80, ...(settings.indicators ?? {}) });
  const num = (v: unknown) => (v === "" || v == null ? null : Number(v));
  return (
    <Section id="alertas" title="Alertas e regras" description="Limites usados nos indicadores, alertas e na sugestão de criticidade">
      <form className="space-y-5" onSubmit={async (e) => {
        e.preventDefault();
        const ok1 = await save("alerts", Object.fromEntries(Object.entries(a).map(([k, v]) => [k, Number(v)])), "Alertas salvos.");
        const ok2 = ok1 && await save("carrier_critical_rule", { min_days_open: num(c.min_days_open), min_amount: num(c.min_amount) }, "Regra de criticidade salva.");
        const ok3 = ok2 && await save("indicators", { weekly_attention_below_percent: Number(ind.weekly_attention_below_percent) }, "Indicadores salvos.");
        if (ok3) router.refresh();
      }}>
        <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
          <NumField id="al-1" label="Ação próxima do vencimento" suffix="dias" value={a.action_due_soon_days} onChange={(v) => setA({ ...a, action_due_soon_days: v })} />
          <NumField id="al-2" label="Documento a vencer" suffix="dias" value={a.document_expiry_days} onChange={(v) => setA({ ...a, document_expiry_days: v })} />
          <NumField id="al-3" label="Transportadora sem retorno" suffix="dias" value={a.carrier_no_return_days} onChange={(v) => setA({ ...a, carrier_no_return_days: v })} />
          <NumField id="al-4" label="Tema sem atualização" suffix="dias" value={a.theme_stale_days} onChange={(v) => setA({ ...a, theme_stale_days: v })} />
        </div>
        <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
          <NumField id="cr-1" label="Crítica: aberta há mais de" suffix="dias" allowEmpty value={c.min_days_open as number} onChange={(v) => setC({ ...c, min_days_open: v })} help="Vazio desativa o critério" />
          <NumField id="cr-2" label="Crítica: valor a partir de" suffix="R$" allowEmpty value={c.min_amount as number} onChange={(v) => setC({ ...c, min_amount: v })} help="Vazio desativa o critério" />
          <NumField id="in-1" label="Tema semanal em atenção abaixo de" suffix="%" value={ind.weekly_attention_below_percent} onChange={(v) => setInd({ ...ind, weekly_attention_below_percent: v })} />
        </div>
        <p className="text-xs text-ink-muted">A regra de criticidade apenas <strong>sugere</strong> pendências críticas; a marcação continua sendo decisão do usuário.</p>
        <Button type="submit"><Save />Salvar alertas e regras</Button>
      </form>
    </Section>
  );
}

function Themes({ themes }: { themes: Theme[] }) {
  return (
    <Section id="temas" title="Temas semanais" description="Os nomes e números dos 23 temas são preservados. Ajuste a informação esperada e o tipo de medição.">
      <div className="overflow-x-auto rounded-lg border border-line">
        <table className="w-full min-w-[760px] text-left text-sm">
          <thead className="bg-muted/70 text-xs text-ink-muted"><tr><th className="px-3 py-2 font-medium">Tema</th><th className="px-3 py-2 font-medium">Informação esperada</th><th className="px-3 py-2 font-medium">Medição</th><th className="px-3 py-2 font-medium">Ativo</th><th className="px-3 py-2" /></tr></thead>
          <tbody className="divide-y divide-line">{themes.map((t) => <ThemeRow key={t.id} t={t} />)}</tbody>
        </table>
      </div>
    </Section>
  );
}

function ThemeRow({ t }: { t: Theme }) {
  const router = useRouter();
  const [v, setV] = React.useState({ expected_info: t.expected_info ?? "", measure_type: t.measure_type, active: t.active });
  const dirty = v.expected_info !== (t.expected_info ?? "") || v.measure_type !== t.measure_type || v.active !== t.active;
  return (
    <tr className="align-top">
      <td className="px-3 py-2"><span className="mr-1.5 text-xs font-semibold text-ink-subtle">{t.number}</span>{t.name}<div className="mt-0.5"><FrontBadge code={t.front_code} /></div></td>
      <td className="px-3 py-2"><Textarea rows={1} className="min-h-9" value={v.expected_info} onChange={(e) => setV({ ...v, expected_info: e.target.value })} aria-label={`Informação esperada do tema ${t.number}`} /></td>
      <td className="px-3 py-2"><Select value={v.measure_type} onChange={(e) => setV({ ...v, measure_type: e.target.value })} aria-label={`Medição do tema ${t.number}`}><option value="quantitativo">Quantitativo</option><option value="qualitativo">Qualitativo</option></Select></td>
      <td className="px-3 py-2 pt-4"><Checkbox checked={v.active} onChange={(e) => setV({ ...v, active: e.target.checked })} aria-label={`Tema ${t.number} ativo`} /></td>
      <td className="px-3 py-2">
        <Button size="sm" variant={dirty ? "primary" : "ghost"} disabled={!dirty} onClick={async () => {
          const r = await updateThemeAction(t.id, v);
          if (!r.ok) return toast.error(r.error);
          toast.success(`Tema ${t.number} atualizado.`); router.refresh();
        }}>Salvar</Button>
      </td>
    </tr>
  );
}

function Templates({ templates }: { templates: Template[] }) {
  const [editing, setEditing] = React.useState<Template | "new" | null>(null);
  const router = useRouter();
  const confirm = useConfirm();
  const lookups = useLookups();
  return (
    <Section id="rotina" title="Rotina diária" description="Atividades recorrentes geradas automaticamente. Editar cria uma nova versão; os registros passados mantêm a versão anterior."
      action={<Button size="sm" onClick={() => setEditing("new")}><Plus />Nova atividade</Button>}>
      <ul className="divide-y divide-line rounded-lg border border-line">
        {templates.map((t) => (
          <li key={t.id} className="flex flex-wrap items-center gap-3 px-3 py-2.5">
            <span className="w-20 text-xs font-medium text-ink-muted tabular">{t.time_label}</span>
            <div className="min-w-0 flex-1">
              <p className="text-sm font-medium">{t.name}</p>
              <p className="text-xs text-ink-muted">{describeRecurrence(t.recurrence)}{t.expected_delivery ? ` · ${t.expected_delivery}` : ""} · v{t.version} desde {formatDateBR(t.valid_from)}</p>
            </div>
            <FrontBadge code={lookups.fronts.find((f) => f.id === t.front_id)?.code} />
            <Button size="icon-sm" variant="ghost" aria-label={`Editar ${t.name}`} onClick={() => setEditing(t)}><Pencil /></Button>
            <Button size="icon-sm" variant="danger-ghost" aria-label={`Desativar ${t.name}`} onClick={async () => {
              if (!(await confirm({ title: `Desativar "${t.name}"?`, description: "A atividade deixa de ser gerada a partir de hoje. O histórico já registrado é mantido.", confirmLabel: "Desativar" }))) return;
              const r = await deactivateRoutineTemplateAction(t.id);
              if (!r.ok) return toast.error(r.error);
              toast.success("Atividade desativada."); router.refresh();
            }}><Power /></Button>
          </li>
        ))}
      </ul>
      {editing && <TemplateDialog t={editing === "new" ? null : editing} onClose={() => setEditing(null)} />}
    </Section>
  );
}

function TemplateDialog({ t, onClose }: { t: Template | null; onClose: () => void }) {
  const lookups = useLookups();
  const router = useRouter();
  const rec = t?.recurrence ?? { type: "business_days" };
  const [v, setV] = React.useState({
    name: t?.name ?? "", description: t?.description ?? "", time_label: t?.time_label ?? "", start_time: t?.start_time?.slice(0, 5) ?? "", end_time: t?.end_time?.slice(0, 5) ?? "",
    front_id: t?.front_id ?? "", record_location: t?.record_location ?? "", expected_delivery: t?.expected_delivery ?? "", sort_order: t?.sort_order ?? 0,
    rtype: rec.type as string, weekdays: rec.type === "weekly" ? (rec as { weekdays: number[] }).weekdays : [1], rule: rec.type === "monthly" ? (rec as { rule: string }).rule : "last_business_day",
  });
  const [busy, setBusy] = React.useState(false);
  const upd = (k: keyof typeof v) => (e: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement | HTMLSelectElement>) => setV((s) => ({ ...s, [k]: e.target.value }));
  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent size="lg" title={t ? `Editar: ${t.name}` : "Nova atividade da rotina"} description={t ? "Ao salvar, uma nova versão passa a valer e as execuções anteriores ficam preservadas." : undefined}>
        <form onSubmit={async (e) => {
          e.preventDefault();
          const recurrence = v.rtype === "weekly" ? { type: "weekly", weekdays: v.weekdays } : v.rtype === "monthly" ? { type: "monthly", rule: v.rule } : { type: v.rtype };
          setBusy(true);
          const r = await saveRoutineTemplateAction(t?.id ?? null, {
            name: v.name, description: v.description || null, time_label: v.time_label, start_time: v.start_time || null, end_time: v.end_time || null,
            front_id: v.front_id || null, record_location: v.record_location || null, expected_delivery: v.expected_delivery || null, sort_order: Number(v.sort_order) || 0, recurrence,
          });
          setBusy(false);
          if (!r.ok) return toast.error(r.error);
          toast.success(t ? "Nova versão da atividade salva." : "Atividade criada.");
          onClose(); router.refresh();
        }}>
          <div className="grid gap-4 px-6 py-5 sm:grid-cols-2">
            <div className="flex flex-col gap-1.5 sm:col-span-2"><Label htmlFor="tp-name">Atividade</Label><Input id="tp-name" value={v.name} onChange={upd("name")} required /></div>
            <div className="flex flex-col gap-1.5 sm:col-span-2"><Label htmlFor="tp-desc">Descrição</Label><Textarea id="tp-desc" rows={2} value={v.description} onChange={upd("description")} /></div>
            <div className="flex flex-col gap-1.5"><Label htmlFor="tp-time">Horário ou momento</Label><Input id="tp-time" value={v.time_label} onChange={upd("time_label")} placeholder="Ex.: 08h, Até 10h, Fim do dia" required /></div>
            <div className="grid grid-cols-2 gap-2">
              <div className="flex flex-col gap-1.5"><Label htmlFor="tp-st">Início</Label><Input id="tp-st" type="time" value={v.start_time} onChange={upd("start_time")} /></div>
              <div className="flex flex-col gap-1.5"><Label htmlFor="tp-et">Fim</Label><Input id="tp-et" type="time" value={v.end_time} onChange={upd("end_time")} /></div>
            </div>
            <div className="flex flex-col gap-1.5"><Label htmlFor="tp-front">Frente</Label><Select id="tp-front" value={v.front_id} onChange={upd("front_id")}><option value="">Transversal</option>{lookups.fronts.map((f) => <option key={f.id} value={f.id}>{f.name}</option>)}</Select></div>
            <div className="flex flex-col gap-1.5"><Label htmlFor="tp-order">Ordem de exibição</Label><Input id="tp-order" type="number" value={v.sort_order} onChange={upd("sort_order")} /></div>
            <div className="flex flex-col gap-1.5"><Label htmlFor="tp-loc">Onde registrar</Label><Input id="tp-loc" value={v.record_location} onChange={upd("record_location")} /></div>
            <div className="flex flex-col gap-1.5"><Label htmlFor="tp-del">Entrega esperada</Label><Input id="tp-del" value={v.expected_delivery} onChange={upd("expected_delivery")} /></div>
            <fieldset className="flex flex-col gap-2 sm:col-span-2">
              <legend className="mb-1.5 text-[13px] font-medium">Recorrência</legend>
              <Select value={v.rtype} onChange={upd("rtype")} aria-label="Tipo de recorrência" className="w-auto">
                <option value="business_days">Todos os dias úteis</option>
                <option value="daily">Todos os dias</option>
                <option value="weekly">Dias da semana específicos</option>
                <option value="monthly">Mensal</option>
              </Select>
              {v.rtype === "weekly" && (
                <div className="flex flex-wrap gap-3">
                  {["Seg", "Ter", "Qua", "Qui", "Sex", "Sáb", "Dom"].map((d, i) => (
                    <label key={d} className="flex items-center gap-1.5 text-sm"><Checkbox checked={v.weekdays.includes(i + 1)} onChange={(e) => setV((s) => ({ ...s, weekdays: e.target.checked ? [...s.weekdays, i + 1].sort() : s.weekdays.filter((x) => x !== i + 1) }))} />{d}</label>
                  ))}
                </div>
              )}
              {v.rtype === "monthly" && (
                <Select value={v.rule} onChange={upd("rule")} aria-label="Regra mensal" className="w-auto">
                  <option value="last_business_day">Último dia útil do mês</option>
                  <option value="first_business_day">Primeiro dia útil do mês</option>
                </Select>
              )}
            </fieldset>
          </div>
          <DialogFooter><Button type="button" variant="secondary" onClick={onClose}>Cancelar</Button><Button type="submit" loading={busy}>Salvar</Button></DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

function Options({ options }: { options: Record<string, string[]> }) {
  const router = useRouter();
  const [v, setV] = React.useState<Record<string, string>>(Object.fromEntries(Object.entries(options).map(([k, list]) => [k, (Array.isArray(list) ? list : []).map((x) => (typeof x === "string" ? x : (x as { label: string }).label)).join("\n")])));
  return (
    <Section id="listas" title="Listas de opções" description="Uma opção por linha. Registros antigos mantêm o valor gravado mesmo que a opção seja removida.">
      <form onSubmit={async (e) => {
        e.preventDefault();
        const value = Object.fromEntries(Object.entries(v).map(([k, text]) => [k, [...new Set(text.split("\n").map((s) => s.trim()).filter(Boolean))]]));
        if (await save("options", value, "Listas de opções salvas.")) router.refresh();
      }}>
        <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">
          {Object.keys(v).map((k) => (
            <div key={k} className="flex flex-col gap-1.5">
              <Label htmlFor={`opt-${k}`}>{OPTION_LABELS[k] ?? k.replace(/_/g, " ")}</Label>
              <Textarea id={`opt-${k}`} rows={5} value={v[k]} onChange={(e) => setV({ ...v, [k]: e.target.value })} />
            </div>
          ))}
        </div>
        <Button type="submit" className="mt-4"><Save />Salvar listas</Button>
      </form>
    </Section>
  );
}

function Holidays({ holidays, national }: { holidays: string[]; national: string[] }) {
  const router = useRouter();
  const [date, setDate] = React.useState("");
  const update = async (list: string[], msg: string) => { if (await save("holidays", list, msg)) router.refresh(); };
  return (
    <Section id="feriados" title="Feriados" description="Usados no cálculo de dias úteis da rotina diária. Os feriados nacionais (incluindo a Sexta-feira Santa) já são considerados automaticamente.">
      <div className="grid gap-5 md:grid-cols-2">
        <div>
          <p className="mb-2 text-[13px] font-medium">Feriados adicionais (municipais, estaduais, pontes)</p>
          <form className="mb-3 flex gap-2" onSubmit={(e) => { e.preventDefault(); if (date) update([...holidays, date], "Feriado adicionado.").then(() => setDate("")); }}>
            <Input type="date" value={date} onChange={(e) => setDate(e.target.value)} aria-label="Data do feriado" className="w-auto" required />
            <Button type="submit" variant="secondary"><Plus />Adicionar</Button>
          </form>
          {holidays.length === 0 ? <p className="text-[13px] text-ink-muted">Nenhum feriado adicional.</p> : (
            <ul className="flex flex-wrap gap-2">
              {holidays.map((h) => (
                <li key={h} className="inline-flex items-center gap-1 rounded-full bg-brand-50 py-0.5 pl-2.5 pr-1 text-xs text-brand-700 tabular">
                  {formatDateBR(h)}
                  <button type="button" className="cursor-pointer rounded-full p-0.5 hover:bg-brand-100" aria-label={`Remover ${formatDateBR(h)}`} onClick={() => update(holidays.filter((x) => x !== h), "Feriado removido.")}><X className="size-3" /></button>
                </li>
              ))}
            </ul>
          )}
        </div>
        <div>
          <p className="mb-2 text-[13px] font-medium">Nacionais (automáticos)</p>
          <ul className="flex flex-wrap gap-1.5">{national.map((h) => <li key={h}><Badge>{formatDateBR(h)}</Badge></li>)}</ul>
        </div>
      </div>
    </Section>
  );
}

function Uploads({ uploads }: { uploads: { max_image_mb?: number; max_document_mb?: number } }) {
  const router = useRouter();
  const [v, setV] = React.useState({ max_image_mb: uploads.max_image_mb ?? 15, max_document_mb: uploads.max_document_mb ?? 25 });
  return (
    <Section id="uploads" title="Uploads" description="Limites por arquivo. Tipos aceitos: imagens (JPG, PNG, WebP, HEIC), PDF, Excel, Word, PowerPoint e CSV; o conteúdo real do arquivo é verificado no servidor.">
      <form className="flex flex-wrap items-end gap-4" onSubmit={async (e) => { e.preventDefault(); if (await save("uploads", { max_image_mb: Number(v.max_image_mb), max_document_mb: Number(v.max_document_mb) }, "Limites salvos.")) router.refresh(); }}>
        <NumField id="up-1" label="Imagens" suffix="MB" value={v.max_image_mb} onChange={(x) => setV({ ...v, max_image_mb: Number(x) })} />
        <NumField id="up-2" label="Documentos" suffix="MB" value={v.max_document_mb} onChange={(x) => setV({ ...v, max_document_mb: Number(x) })} />
        <Button type="submit" variant="secondary"><Save />Salvar</Button>
      </form>
    </Section>
  );
}

function Backup() {
  return (
    <Section id="backup" title="Backup e recuperação" description="Exporte periodicamente os dados e mantenha os backups automáticos do Supabase ativos.">
      <div className="space-y-3 text-sm">
        <Button asChild><a href="/api/backup" download><Download />Baixar backup dos dados (JSON)</a></Button>
        <ul className="list-disc space-y-1 pl-5 text-[13px] text-ink-muted">
          <li>O arquivo contém todos os registros, configurações, histórico e auditoria. Guarde-o em local seguro: ele contém dados operacionais.</li>
          <li>Os arquivos das evidências ficam no Supabase Storage (bucket <code>evidencias</code>) e devem ser copiados à parte.</li>
          <li>Restauração: <code>DATABASE_URL=… npx tsx scripts/restore-backup.ts backup.json --confirmar</code> em um banco com as migrations aplicadas (substitui os dados atuais).</li>
          <li>Em produção, use também os backups diários do Supabase (e Point-in-Time Recovery, se o plano permitir).</li>
        </ul>
      </div>
    </Section>
  );
}
