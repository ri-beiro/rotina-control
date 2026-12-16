import "server-only";
import postgres from "postgres";
import { env } from "./env";

/**
 * Conexão direta com o PostgreSQL do Supabase (pooler em modo transação na
 * Vercel). Usada apenas no servidor; nenhuma chave chega ao navegador.
 */
// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Sql = postgres.Sql<any>;

const globalForDb = globalThis as unknown as { __rcSql?: Sql };

function createClient(url: string): Sql {
  return postgres(url, {
    max: process.env.VERCEL ? 5 : 10,
    // sem pipelining: o pooler do Supabase (Supavisor, modo transação) trava com várias
    // consultas enviadas em sequência na mesma conexão antes das respostas
    max_pipeline: 1,
    idle_timeout: 20,
    connect_timeout: 15,
    prepare: false, // compatível com o pooler em modo transação (Supavisor/PgBouncer)
    onnotice: () => {},
    types: {
      // date → string ISO (sem conversão de fuso)
      date: { to: 1082, from: [1082], serialize: (x: string) => x, parse: (x: string) => x },
      // numeric/bigint → number
      numeric: { to: 1700, from: [1700], serialize: (x: number) => String(x), parse: (x: string) => Number(x) },
      bigint: { to: 20, from: [20], serialize: (x: number) => String(x), parse: (x: string) => Number(x) },
    },
  });
}

export function sql(): Sql {
  if (!globalForDb.__rcSql) globalForDb.__rcSql = createClient(env().DATABASE_URL);
  return globalForDb.__rcSql;
}

// eslint-disable-next-line @typescript-eslint/no-explicit-any
export type Tx = postgres.TransactionSql<any>;

/** Executa em transação, identificando o operador para a auditoria. */
export async function tx<T>(fn: (t: Tx) => Promise<T>, actor = "sistema-local"): Promise<T> {
  return sql().begin(async (t) => {
    await t`select set_config('app.actor', ${actor}, true)`;
    return fn(t as Tx);
  }) as Promise<T>;
}

/** Para testes: troca a conexão. */
export function __setSqlForTests(client: Sql | undefined) {
  globalForDb.__rcSql = client;
}
