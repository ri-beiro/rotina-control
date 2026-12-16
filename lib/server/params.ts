import "server-only";
import { isISODate } from "@/lib/domain/dates";
import type { FrontCode } from "@/lib/domain/labels";
import type { ListParams } from "./resources";

export type SP = Record<string, string | string[] | undefined>;

export function str(sp: SP, k: string): string | undefined {
  const v = sp[k];
  const s = Array.isArray(v) ? v[0] : v;
  return s && s.length <= 200 ? s : undefined;
}

export function frontParam(sp: SP): FrontCode | undefined {
  const f = str(sp, "frente");
  return f === "seguranca" || f === "qualidade" || f === "canhotos" ? f : undefined;
}

export function periodParams(sp: SP): { from?: string; to?: string } {
  const from = str(sp, "de");
  const to = str(sp, "ate");
  return { from: from && isISODate(from) ? from : undefined, to: to && isISODate(to) ? to : undefined };
}

export function listParams(sp: SP): ListParams {
  const page = Number(str(sp, "page") ?? 1);
  return {
    q: str(sp, "q"),
    status: str(sp, "status"),
    ...periodParams(sp),
    front: frontParam(sp),
    page: Number.isFinite(page) && page > 0 ? Math.floor(page) : 1,
    sort: str(sp, "sort"),
    dir: str(sp, "dir") === "asc" ? "asc" : "desc",
  };
}
