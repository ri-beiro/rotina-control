"use client";
import * as React from "react";
import { useForm, Controller, type UseFormReturn } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { Plus, Trash2, Check, X, Minus } from "lucide-react";
import { toast } from "sonner";
import { useRouter } from "next/navigation";
import { Button } from "@/components/ui/button";
import { Input, Textarea, Select, Label, Checkbox } from "@/components/ui/input";
import { DialogFooter } from "@/components/ui/dialog";
import { useLookups, useOptionList } from "./lookups-context";
import { buildSchema } from "@/lib/resources/schema";
import { getResource, type FieldDef } from "@/lib/resources/registry";
import { saveRecordAction } from "@/app/actions/resources";
import { todayISO } from "@/lib/domain/dates";
import { cn } from "@/lib/utils";

export interface ResourceFormProps {
  resourceKey: string;
  recordId?: string | null;
  initial?: Record<string, unknown> | null;
  /** valores iniciais para um novo registro (ex.: ação criada a partir de uma inspeção) */
  preset?: Record<string, unknown>;
  origin?: { fk: string; id: string };
  onSaved?: (id: string) => void;
  onCancel?: () => void;
}

function initialValue(f: FieldDef, initial: Record<string, unknown> | null | undefined, preset?: Record<string, unknown>) {
  const v = initial?.[f.name] ?? preset?.[f.name];
  if (v !== undefined && v !== null) {
    if (f.type === "money" || f.type === "number") return String(v).replace(".", ",");
    if (f.type === "int") return String(v);
    if (f.type === "date") return String(v).slice(0, 10);
    return v;
  }
  if (initial) return f.type === "boolean" ? false : f.type === "checklist" ? [] : "";
  if (f.default !== undefined) return f.default;
  if (f.type === "date" && f.required) return todayISO();
  if (f.type === "boolean") return false;
  if (f.type === "checklist") return [];
  return "";
}

export function ResourceForm({ resourceKey, recordId, initial, preset, origin, onSaved, onCancel }: ResourceFormProps) {
  const resource = getResource(resourceKey);
  const router = useRouter();
  const schema = React.useMemo(() => buildSchema(resource), [resource]);
  const defaults = React.useMemo(
    () => Object.fromEntries(resource.fields.filter((f) => !f.readOnly).map((f) => [f.name, initialValue(f, initial, preset)])),
    [resource, initial, preset],
  );
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const form = useForm<Record<string, unknown>>({ resolver: zodResolver(schema as any) as any, defaultValues: defaults, mode: "onTouched" });
  const [pending, startTransition] = React.useTransition();

  const onSubmit = form.handleSubmit((values) => {
    startTransition(async () => {
      const res = await saveRecordAction(resourceKey, recordId ?? null, values as Record<string, unknown>, origin ? { originFk: origin.fk, originId: origin.id } : {});
      if (!res.ok) {
        for (const [k, msgs] of Object.entries(res.fieldErrors ?? {})) form.setError(k as never, { message: msgs[0] });
        toast.error(res.error);
        return;
      }
      toast.success(recordId ? `Alterações salvas: ${resource.singular.toLowerCase()}.` : `Registro salvo: ${resource.singular.toLowerCase()}.`);
      router.refresh();
      onSaved?.(res.data.id);
    });
  });

  return (
    <form onSubmit={onSubmit} noValidate>
      <div className="grid grid-cols-1 gap-x-5 gap-y-4 px-6 py-5 sm:grid-cols-2">
        {resource.fields.filter((f) => !f.readOnly).map((f) => (
          <FieldRow key={f.name} field={f} form={form as never} />
        ))}
      </div>
      <DialogFooter>
        {onCancel && <Button type="button" variant="secondary" onClick={onCancel}>Cancelar</Button>}
        <Button type="submit" loading={pending}>{recordId ? "Salvar alterações" : "Registrar"}</Button>
      </DialogFooter>
    </form>
  );
}

function FieldRow({ field: f, form }: { field: FieldDef; form: UseFormReturn<Record<string, unknown>> }) {
  const err = form.formState.errors[f.name]?.message as string | undefined;
  const id = `f-${f.name}`;
  const wide = f.wide || f.type === "textarea" || f.type === "checklist";
  if (f.type === "boolean") {
    return (
      <div className={cn("flex items-center gap-2.5 pt-1", wide && "sm:col-span-2")}>
        <Controller control={form.control} name={f.name} render={({ field }) => (
          <Checkbox id={id} checked={Boolean(field.value)} onChange={(e) => field.onChange(e.target.checked)} />
        )} />
        <Label htmlFor={id} className="cursor-pointer">{f.label}</Label>
      </div>
    );
  }
  return (
    <div className={cn("flex flex-col gap-1.5", wide && "sm:col-span-2")}>
      <Label htmlFor={id}>
        {f.label}
        {f.required && <span className="ml-0.5 text-danger" aria-hidden>*</span>}
      </Label>
      <FieldInput field={f} form={form} id={id} invalid={!!err} />
      {err ? <p className="text-xs text-danger" role="alert">{err}</p> : f.help ? <p className="text-xs text-ink-muted">{f.help}</p> : null}
    </div>
  );
}

function FieldInput({ field: f, form, id, invalid }: { field: FieldDef; form: UseFormReturn<Record<string, unknown>>; id: string; invalid: boolean }) {
  const lookups = useLookups();
  const optionList = useOptionList(f.optionsKey);
  const common = { id, "aria-invalid": invalid, "aria-required": f.required };
  switch (f.type) {
    case "textarea":
      return <Textarea {...common} {...form.register(f.name)} rows={3} />;
    case "date":
      return <Input type="date" {...common} {...form.register(f.name)} />;
    case "datetime":
      return <Input type="datetime-local" {...common} {...form.register(f.name)} />;
    case "int":
      return <Input type="number" inputMode="numeric" step={1} min={f.min} {...common} {...form.register(f.name)} />;
    case "number":
    case "money":
      return <Input inputMode="decimal" placeholder={f.type === "money" ? "0,00" : undefined} {...common} {...form.register(f.name)} className="tabular" />;
    case "select": {
      const opts = f.options ?? optionList;
      const current = form.watch(f.name) as string;
      const extra = current && !opts.some((o) => o.value === current) ? [{ value: current, label: current }] : [];
      return (
        <Select {...common} {...form.register(f.name)}>
          <option value="">Selecione…</option>
          {[...opts, ...extra].map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}
        </Select>
      );
    }
    case "front":
      return (
        <Select {...common} {...form.register(f.name)}>
          <option value="">Selecione…</option>
          {lookups.fronts.map((o) => <option key={o.id} value={o.id}>{o.name}</option>)}
        </Select>
      );
    case "theme":
      return (
        <Select {...common} {...form.register(f.name)}>
          <option value="">Sem tema vinculado</option>
          {lookups.fronts.map((fr) => (
            <optgroup key={fr.id} label={fr.name}>
              {lookups.themes.filter((t) => t.front_id === fr.id).map((t) => <option key={t.id} value={t.id}>{t.number}. {t.name}</option>)}
            </optgroup>
          ))}
        </Select>
      );
    case "carrier":
      return (
        <Select {...common} {...form.register(f.name)}>
          <option value="">{lookups.carriers.length ? "Selecione…" : "Cadastre uma transportadora primeiro"}</option>
          {lookups.carriers.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
        </Select>
      );
    case "checklist":
      return <Controller control={form.control} name={f.name} render={({ field }) => (
        <ChecklistEditor value={(field.value as ChecklistItem[]) ?? []} onChange={field.onChange} />
      )} />;
    default:
      return <Input {...common} {...form.register(f.name)} placeholder={f.placeholder} />;
  }
}

interface ChecklistItem { item: string; conforme: boolean | null; observacao?: string | null }

function ChecklistEditor({ value, onChange }: { value: ChecklistItem[]; onChange: (v: ChecklistItem[]) => void }) {
  const [draft, setDraft] = React.useState("");
  const update = (i: number, patch: Partial<ChecklistItem>) => onChange(value.map((v, j) => (j === i ? { ...v, ...patch } : v)));
  const add = () => {
    if (!draft.trim()) return;
    onChange([...value, { item: draft.trim(), conforme: null, observacao: null }]);
    setDraft("");
  };
  const nc = value.filter((v) => v.conforme === false).length;
  return (
    <div className="rounded-lg border border-line">
      {value.length > 0 && (
        <ul className="divide-y divide-line">
          {value.map((v, i) => (
            <li key={i} className="flex flex-col gap-2 p-2.5 sm:flex-row sm:items-center">
              <span className="min-w-0 flex-1 text-sm">{v.item}</span>
              <div className="flex items-center gap-1" role="radiogroup" aria-label={`Avaliação de ${v.item}`}>
                {([[true, "Conforme", Check, "bg-success text-white"], [false, "Não conforme", X, "bg-danger text-white"], [null, "Não avaliado", Minus, "bg-slate-500 text-white"]] as const).map(([val, label, Icon, active]) => (
                  <button key={label} type="button" role="radio" aria-checked={v.conforme === val} title={label}
                    onClick={() => update(i, { conforme: val })}
                    className={cn("grid size-7 cursor-pointer place-items-center rounded-md border border-line text-ink-muted", v.conforme === val && active)}>
                    <Icon className="size-3.5" />
                  </button>
                ))}
              </div>
              <Input className="h-8 sm:w-56" placeholder="Observação" value={v.observacao ?? ""} onChange={(e) => update(i, { observacao: e.target.value || null })} aria-label="Observação do item" />
              <Button type="button" variant="danger-ghost" size="icon-sm" onClick={() => onChange(value.filter((_, j) => j !== i))} aria-label="Remover item"><Trash2 /></Button>
            </li>
          ))}
        </ul>
      )}
      <div className="flex gap-2 border-t border-line bg-muted/60 p-2 first:border-t-0">
        <Input className="h-8" placeholder="Adicionar item avaliado…" value={draft} onChange={(e) => setDraft(e.target.value)}
          onKeyDown={(e) => { if (e.key === "Enter") { e.preventDefault(); add(); } }} aria-label="Novo item avaliado" />
        <Button type="button" size="sm" variant="secondary" onClick={add}><Plus />Adicionar</Button>
      </div>
      {value.length > 0 && <p className="border-t border-line px-3 py-1.5 text-xs text-ink-muted">{value.length} itens · {nc} não conforme(s) — o número de desvios é calculado automaticamente.</p>}
    </div>
  );
}
