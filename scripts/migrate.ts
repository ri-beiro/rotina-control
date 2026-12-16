/**
 * Aplica as migrations SQL de supabase/migrations em ordem, registrando
 * cada uma em public.schema_migrations. Idempotente.
 *   DATABASE_URL=postgres://... npx tsx scripts/migrate.ts
 * Também é possível usar `supabase db push` com a Supabase CLI.
 */
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import postgres from "postgres";

export async function migrate(url: string, log = console.log) {
  const sql = postgres(url, { max: 1, onnotice: () => {} });
  try {
    await sql`create table if not exists public.schema_migrations (
      version text primary key, applied_at timestamptz not null default now())`;
    const dir = join(process.cwd(), "supabase", "migrations");
    const files = readdirSync(dir).filter((f) => f.endsWith(".sql")).sort();
    const done = new Set((await sql`select version from public.schema_migrations`).map((r) => r.version as string));
    for (const file of files) {
      if (done.has(file)) continue;
      const body = readFileSync(join(dir, file), "utf8");
      await sql.begin(async (tx) => {
        await tx.unsafe(body);
        await tx`insert into public.schema_migrations (version) values (${file})`;
      });
      log(`✔ ${file}`);
    }
  } finally {
    await sql.end();
  }
}

if (process.argv[1]?.endsWith("migrate.ts")) {
  const url = process.env.DATABASE_URL_DIRECT ?? process.env.DATABASE_URL;
  if (!url) {
    console.error("Defina DATABASE_URL (ou DATABASE_URL_DIRECT).");
    process.exit(1);
  }
  migrate(url).then(() => console.log("Migrations aplicadas."), (e) => {
    console.error(e);
    process.exit(1);
  });
}
