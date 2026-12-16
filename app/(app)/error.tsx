"use client";
import { AlertTriangle, RotateCw } from "lucide-react";
import * as React from "react";
import { Button } from "@/components/ui/button";
import { reloadIfStale, reportClientError } from "@/components/client-error-reporter";

export default function ErrorPage({ error, reset }: { error: Error & { digest?: string }; reset: () => void }) {
  React.useEffect(() => {
    if (!error.digest) reportClientError(error.message, error.stack, "boundary");
    reloadIfStale(error.message);
  }, [error]);
  const offline = /ECONNREFUSED|ENOTFOUND|timeout|connect/i.test(error.message);
  return (
    <div className="mx-auto mt-16 max-w-md rounded-card border border-line bg-white p-8 text-center">
      <div className="mx-auto mb-4 grid size-12 place-items-center rounded-full bg-danger-bg text-danger"><AlertTriangle className="size-6" /></div>
      <h2 className="text-base font-semibold">{offline ? "Sem conexão com o banco de dados" : "Não foi possível carregar esta tela"}</h2>
      <p className="mt-2 text-sm text-ink-muted">
        {offline ? "Verifique a conexão e a configuração DATABASE_URL e tente novamente." : "O erro foi registrado. Tente novamente; se persistir, consulte os logs."}
      </p>
      {error.digest && <p className="mt-2 font-mono text-[11px] text-ink-subtle">Ref.: {error.digest}</p>}
      <Button className="mt-6" onClick={reset}><RotateCw />Tentar novamente</Button>
    </div>
  );
}
