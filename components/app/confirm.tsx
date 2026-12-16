"use client";
import * as React from "react";
import { AlertDialog as A } from "radix-ui";
import { Button } from "@/components/ui/button";

type ConfirmOpts = { title: string; description?: React.ReactNode; confirmLabel?: string; tone?: "danger" | "primary" };
const Ctx = React.createContext<(o: ConfirmOpts) => Promise<boolean>>(async () => false);

export function ConfirmProvider({ children }: { children: React.ReactNode }) {
  const [state, setState] = React.useState<(ConfirmOpts & { resolve: (v: boolean) => void }) | null>(null);
  const confirm = React.useCallback((o: ConfirmOpts) => new Promise<boolean>((resolve) => setState({ ...o, resolve })), []);
  const close = (v: boolean) => { state?.resolve(v); setState(null); };
  return (
    <Ctx.Provider value={confirm}>
      {children}
      <A.Root open={!!state} onOpenChange={(o) => !o && close(false)}>
        <A.Portal>
          <A.Overlay className="fixed inset-0 z-[60] bg-[#0b2545]/40" />
          <A.Content className="fixed left-1/2 top-1/2 z-[61] w-[calc(100%-2rem)] max-w-md -translate-x-1/2 -translate-y-1/2 rounded-xl border border-line bg-white p-6 shadow-2xl">
            <A.Title className="text-base font-semibold text-ink">{state?.title}</A.Title>
            <A.Description asChild><div className="mt-2 text-sm text-ink-muted">{state?.description}</div></A.Description>
            <div className="mt-6 flex justify-end gap-2">
              <A.Cancel asChild><Button variant="secondary">Cancelar</Button></A.Cancel>
              <A.Action asChild><Button variant={state?.tone === "primary" ? "primary" : "danger"} onClick={() => close(true)}>{state?.confirmLabel ?? "Confirmar"}</Button></A.Action>
            </div>
          </A.Content>
        </A.Portal>
      </A.Root>
    </Ctx.Provider>
  );
}

export function useConfirm() {
  return React.useContext(Ctx);
}
