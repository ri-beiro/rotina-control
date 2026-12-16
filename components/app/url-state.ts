"use client";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { useCallback, useTransition } from "react";

/** Estado em URL: filtros compartilháveis, botão voltar funcionando. */
export function useUrlState() {
  const router = useRouter();
  const pathname = usePathname();
  const params = useSearchParams();
  const [pending, start] = useTransition();
  const set = useCallback(
    (patch: Record<string, string | number | null | undefined>, opts: { resetPage?: boolean; prefix?: string } = {}) => {
      const next = new URLSearchParams(params.toString());
      for (const [k, v] of Object.entries(patch)) {
        const key = (opts.prefix ?? "") + k;
        if (v == null || v === "") next.delete(key);
        else next.set(key, String(v));
      }
      if (opts.resetPage !== false && !("page" in patch)) next.delete((opts.prefix ?? "") + "page");
      const qs = next.toString();
      start(() => router.replace(qs ? `${pathname}?${qs}` : pathname, { scroll: false }));
    },
    [params, pathname, router],
  );
  return { params, set, pending, get: (k: string) => params.get(k) ?? undefined };
}
