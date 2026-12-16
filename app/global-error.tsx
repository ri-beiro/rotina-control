"use client";
import * as React from "react";
import { reloadIfStale, reportClientError } from "@/components/client-error-reporter";

export default function GlobalError({ error, reset }: { error: Error & { digest?: string }; reset: () => void }) {
  React.useEffect(() => {
    reportClientError(error.message, error.stack, "global");
    reloadIfStale(error.message);
  }, [error]);
  return (
    <html lang="pt-BR">
      <body style={{ fontFamily: "system-ui, sans-serif", background: "#f2f7fc", margin: 0 }}>
        <div style={{ maxWidth: 420, margin: "18vh auto", background: "#fff", border: "1px solid #dbe5f0", borderRadius: 16, padding: 32, textAlign: "center" }}>
          <h2 style={{ fontSize: 18, margin: 0, color: "#0b2545" }}>Não foi possível abrir esta tela</h2>
          <p style={{ fontSize: 14, color: "#5b6b7f", marginTop: 8 }}>O erro foi registrado. Recarregue a página; se persistir, avise o responsável pelo sistema.</p>
          {error.digest && <p style={{ fontSize: 11, color: "#8a97a8", fontFamily: "monospace" }}>Ref.: {error.digest}</p>}
          <div style={{ display: "flex", gap: 8, justifyContent: "center", marginTop: 20 }}>
            <button onClick={() => location.reload()} style={{ background: "#005EB8", color: "#fff", border: 0, borderRadius: 8, padding: "10px 16px", fontSize: 14, cursor: "pointer" }}>Recarregar</button>
            <button onClick={reset} style={{ background: "#fff", color: "#005EB8", border: "1px solid #005EB8", borderRadius: 8, padding: "10px 16px", fontSize: 14, cursor: "pointer" }}>Tentar novamente</button>
          </div>
        </div>
      </body>
    </html>
  );
}
