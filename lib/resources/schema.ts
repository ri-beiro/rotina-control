import { z } from "zod";
import { isISODate } from "@/lib/domain/dates";
import type { FieldDef, ResourceDef } from "./registry";

/** Vazio continua vazio: "" e espaços viram null, nunca zero. */
const emptyToNull = (v: unknown) => (typeof v === "string" && v.trim() === "" ? null : v);

/** Aceita "1.234,56", "1234,56" e "1234.56". */
export function parseDecimalBR(v: unknown): number | null | typeof NaN {
  if (v == null) return null;
  if (typeof v === "number") return v;
  const s = String(v).trim().replace(/^R\$\s*/, "");
  if (!s) return null;
  let normalized = s;
  if (s.includes(",")) normalized = s.replace(/\./g, "").replace(",", ".");
  const n = Number(normalized);
  return Number.isFinite(n) ? n : NaN;
}

const uuid = z.string().uuid({ message: "Seleção inválida." });

const checklistItem = z.object({
  item: z.string().trim().min(1, "Descreva o item."),
  conforme: z.boolean().nullable(),
  observacao: z.string().trim().max(2000).nullable().optional(),
});

function fieldSchema(f: FieldDef): z.ZodTypeAny {
  let s: z.ZodTypeAny;
  switch (f.type) {
    case "text":
      s = z.string().trim().max(500, "Máximo de 500 caracteres.");
      break;
    case "textarea":
      s = z.string().trim().max(10000, "Texto muito longo.");
      break;
    case "date":
      s = z.string().refine(isISODate, "Data inválida.");
      break;
    case "datetime":
      s = z.string().refine((v) => !Number.isNaN(Date.parse(v)), "Data/hora inválida.");
      break;
    case "int":
      s = z.coerce.number({ message: "Informe um número." }).int("Use um número inteiro.");
      if (f.min != null) s = (s as z.ZodNumber).min(f.min, `Mínimo ${f.min}.`);
      break;
    case "number":
    case "money":
      s = z.preprocess(parseDecimalBR, z.number({ message: "Valor inválido." }).refine(Number.isFinite, "Valor inválido."));
      if (f.min != null) s = s.refine((n) => (n as number) >= f.min!, `Mínimo ${f.min}.`);
      break;
    case "boolean":
      s = z.preprocess((v) => v === true || v === "true" || v === "on", z.boolean());
      return s; // boolean nunca é nulo
    case "select":
      s = f.options?.length
        ? z.enum(f.options.map((o) => o.value) as [string, ...string[]], { message: "Selecione uma opção válida." })
        : z.string().trim().min(1).max(200);
      break;
    case "front":
    case "theme":
    case "carrier":
      s = uuid;
      break;
    case "checklist":
      return z.array(checklistItem).max(200).default([]);
  }
  if (f.required) {
    return z.preprocess(emptyToNull, z.any().refine((v) => v != null, { message: "Campo obrigatório." }).pipe(s));
  }
  return z.preprocess(emptyToNull, s.nullable());
}

export function buildSchema(resource: ResourceDef) {
  const shape: Record<string, z.ZodTypeAny> = {};
  for (const f of resource.fields) if (!f.readOnly) shape[f.name] = fieldSchema(f);
  return z.object(shape);
}

export type ResourceValues = Record<string, unknown>;
