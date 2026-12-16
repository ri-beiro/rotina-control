import "server-only";
import { createHash } from "node:crypto";
import { z } from "zod";
import { sql, tx } from "./db";
import { UserError } from "./action";
import { getObject, putObject } from "./storage";
import { detectMime } from "./evidence";
import { isISODate } from "@/lib/domain/dates";

const nonNegInt = (max: number) => z.coerce.number().int("Use um número inteiro.").min(0, "Não pode ser negativo.").max(max);
const optList = z.array(z.string().trim().min(1).max(120)).max(200);

export const SETTING_SCHEMAS = {
  alerts: z.object({
    action_due_soon_days: nonNegInt(60), document_expiry_days: nonNegInt(365),
    carrier_no_return_days: nonNegInt(120), theme_stale_days: nonNegInt(60),
  }),
  carrier_critical_rule: z.object({
    min_days_open: nonNegInt(3650).nullable(),
    min_amount: z.coerce.number().min(0).max(1e12).nullable(),
  }),
  holidays: z.array(z.string().refine(isISODate, "Data inválida.")).max(200),
  branding: z.object({ app_title: z.string().trim().min(1).max(60) }),
  indicators: z.object({ weekly_attention_below_percent: nonNegInt(100) }),
  uploads: z.object({ max_image_mb: nonNegInt(50).refine((n) => n >= 1, "Mínimo 1 MB."), max_document_mb: nonNegInt(50).refine((n) => n >= 1, "Mínimo 1 MB.") }),
  options: z.record(z.string(), optList),
} as const;
export type SettingKey = keyof typeof SETTING_SCHEMAS;

export async function saveSetting(key: string, value: unknown) {
  if (!(key in SETTING_SCHEMAS)) throw new UserError("Configuração desconhecida.");
  const schema = SETTING_SCHEMAS[key as SettingKey];
  let v = schema.parse(value) as unknown;
  return tx(async (t) => {
    const [cur] = await t`select value from app_settings where key = ${key} for update`;
    if (key === "branding" || key === "indicators" || key === "options") v = { ...((cur?.value as object) ?? {}), ...(v as object) };
    if (key === "holidays") v = [...new Set(v as string[])].sort();
    await t`insert into app_settings (key, value) values (${key}, ${t.json(v as never)})
            on conflict (key) do update set value = excluded.value`;
  });
}

const themeSchema = z.object({
  expected_info: z.string().trim().max(500).nullable(),
  measure_type: z.enum(["quantitativo", "qualitativo"]),
  active: z.boolean(),
});

/** Nome e número dos temas não são editáveis aqui (preservar os 23 temas originais). */
export async function updateTheme(id: string, input: unknown) {
  const v = themeSchema.parse(input);
  return tx(async (t) => {
    const r = await t`update themes set ${t({ ...v, expected_info: v.expected_info || null })} where id = ${id} returning id`;
    if (!r.length) throw new UserError("Tema não encontrado.");
  });
}

const LOGO_TYPES = new Set(["image/png", "image/jpeg", "image/webp"]);

export async function saveLogo(file: File) {
  if (file.size > 2 * 1024 * 1024) throw new UserError("O logotipo deve ter no máximo 2 MB.");
  const buf = new Uint8Array(await file.arrayBuffer());
  const mime = await detectMime(buf, file.name);
  if (!mime || !LOGO_TYPES.has(mime)) throw new UserError("Envie o logotipo em PNG, JPEG ou WebP.");
  const sha = createHash("sha256").update(buf).digest("hex");
  const path = `branding/logo-${sha.slice(0, 16)}.${mime.split("/")[1]}`;
  try { await putObject("apresentacoes", path, buf, mime); } catch (e) {
    if (!String(e).match(/exist|EEXIST|Duplicate/i)) throw e;
  }
  await tx(async (t) => {
    const [cur] = await t`select value from app_settings where key = 'branding' for update`;
    const v = { ...((cur?.value as object) ?? {}), logo_path: path, logo_mime: mime };
    await t`insert into app_settings (key, value) values ('branding', ${t.json(v as never)}) on conflict (key) do update set value = excluded.value`;
  });
}

export async function resetLogo() {
  await tx(async (t) => {
    const [cur] = await t`select value from app_settings where key = 'branding' for update`;
    const v = { ...((cur?.value as object) ?? {}), logo_path: null, logo_mime: null };
    await t`update app_settings set value = ${t.json(v as never)} where key = 'branding'`;
  });
}

export async function readLogo(): Promise<{ data: Buffer; mime: string } | null> {
  const [row] = await sql()`select value from app_settings where key = 'branding'`;
  const b = (row?.value ?? {}) as { logo_path?: string | null; logo_mime?: string | null };
  if (!b.logo_path) return null;
  return { data: await getObject("apresentacoes", b.logo_path), mime: b.logo_mime ?? "image/png" };
}
