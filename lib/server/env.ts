import "server-only";
import { z } from "zod";

const schema = z.object({
  NODE_ENV: z.enum(["development", "production", "test"]).default("development"),
  DATABASE_URL: z.string().min(1, "DATABASE_URL é obrigatória"),
  SUPABASE_URL: z.string().url().optional(),
  SUPABASE_SERVICE_ROLE_KEY: z.string().min(20).optional(),
  STORAGE_DRIVER: z.enum(["supabase", "database", "local"]).optional(),
  LOCAL_STORAGE_DIR: z.string().default(".data/storage"),
  ACCESS_PASSWORD: z.string().min(8).optional(),
  ACCESS_SECRET: z.string().min(32).optional(),
  ALLOW_PUBLIC_ACCESS: z.enum(["true", "false"]).optional(),
  RATE_LIMIT_WRITES_PER_MINUTE: z.coerce.number().int().positive().default(120),
});

export type Env = z.infer<typeof schema>;
let cached: Env | null = null;

export function env(): Env {
  if (cached) return cached;
  const parsed = schema.safeParse(process.env);
  if (!parsed.success) {
    throw new Error(
      "Configuração inválida: " + parsed.error.issues.map((i) => `${i.path.join(".")}: ${i.message}`).join("; "),
    );
  }
  const e = parsed.data;
  if (e.NODE_ENV === "production") {
    const driver = e.STORAGE_DRIVER ?? (e.SUPABASE_URL ? "supabase" : "local");
    const ok = driver === "database" || (driver === "supabase" && e.SUPABASE_URL && e.SUPABASE_SERVICE_ROLE_KEY);
    if (!ok) {
      if (process.env.CI_ALLOW_LOCAL_STORAGE !== "true") {
        throw new Error("Em produção, use STORAGE_DRIVER=database ou configure SUPABASE_URL e SUPABASE_SERVICE_ROLE_KEY (Supabase Storage).");
      }
    }
  }
  cached = e;
  return e;
}

export function storageDriver(): "supabase" | "database" | "local" {
  const e = env();
  return e.STORAGE_DRIVER ?? (e.SUPABASE_URL && e.SUPABASE_SERVICE_ROLE_KEY ? "supabase" : "local");
}
