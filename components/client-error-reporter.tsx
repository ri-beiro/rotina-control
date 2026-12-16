"use client";
import * as React from "react";

/** Erros típicos de versão desatualizada (deploy novo enquanto a página estava aberta). */
const STALE = /ChunkLoadError|Loading chunk|Failed to fetch dynamically imported module|Importing a module script failed|Server Action .* was not found|Failed to find Server Action/i;

export function reportClientError(message: string, stack?: string, kind = "error") {
  try {
    const payload = JSON.stringify({ message, stack, url: location.pathname + location.search, kind });
    if (!navigator.sendBeacon?.("/api/client-error", new Blob([payload], { type: "application/json" }))) {
      fetch("/api/client-error", { method: "POST", body: payload, keepalive: true }).catch(() => {});
    }
  } catch {}
}

/** Recarrega uma vez quando a página ficou desatualizada após uma nova publicação. */
export function reloadIfStale(message: string): boolean {
  if (!STALE.test(message)) return false;
  const key = "rc-stale-reload";
  const last = Number(sessionStorage.getItem(key) ?? 0);
  if (Date.now() - last < 30_000) return false;
  sessionStorage.setItem(key, String(Date.now()));
  location.reload();
  return true;
}

export function ClientErrorReporter() {
  React.useEffect(() => {
    const onError = (e: ErrorEvent) => {
      const msg = e.message || String(e.error);
      reportClientError(msg, e.error?.stack, "error");
      reloadIfStale(msg);
    };
    const onRejection = (e: PromiseRejectionEvent) => {
      const r = e.reason as { message?: string; stack?: string } | undefined;
      const msg = r?.message ?? String(e.reason);
      reportClientError(msg, r?.stack, "rejection");
      reloadIfStale(msg);
    };
    window.addEventListener("error", onError);
    window.addEventListener("unhandledrejection", onRejection);
    return () => {
      window.removeEventListener("error", onError);
      window.removeEventListener("unhandledrejection", onRejection);
    };
  }, []);
  return null;
}
