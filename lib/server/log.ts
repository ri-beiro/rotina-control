import "server-only";
import { sql } from "./db";

export async function logEvent(level: "info" | "warn" | "error", source: string, message: string, context?: unknown) {
  const line = `[${level}] ${source}: ${message}`;
  if (level === "error") console.error(line, context ?? "");
  else console.log(line);
  try {
    await sql()`insert into app_events (level, source, message, context)
                values (${level}, ${source}, ${message.slice(0, 2000)}, ${context == null ? null : sql().json(JSON.parse(JSON.stringify(context)))})`;
  } catch {
    // o log nunca pode derrubar a operação principal
  }
}
