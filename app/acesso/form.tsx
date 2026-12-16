"use client";
import * as React from "react";
import { useActionState } from "react";
import { KeyRound } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input, Label } from "@/components/ui/input";
import { unlock } from "./actions";

export function AccessForm({ next }: { next: string }) {
  const [state, action, pending] = useActionState(unlock, { error: null as string | null });
  return (
    <form action={action} className="mt-6 space-y-3">
      <input type="hidden" name="next" value={next} />
      <div className="flex flex-col gap-1.5">
        <Label htmlFor="password">Chave de acesso</Label>
        <Input id="password" name="password" type="password" autoComplete="current-password" required autoFocus aria-invalid={!!state.error} />
        {state.error && <p className="text-xs text-danger" role="alert">{state.error}</p>}
      </div>
      <Button type="submit" className="w-full" loading={pending}><KeyRound />Entrar</Button>
    </form>
  );
}
