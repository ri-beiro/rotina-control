"use client";
import * as React from "react";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import { CheckCircle2, CalendarClock } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogFooter } from "@/components/ui/dialog";
import { Input, Label, Textarea } from "@/components/ui/input";
import { rescheduleActionAction, setActionStatusAction } from "@/app/actions/action-plan";
import { formatDateBR } from "@/lib/domain/dates";

interface Mini { id: string; code: string; title: string; due_date?: string | null; completion_notes?: string | null; evidence_count?: number }

export function ConcludeDialog({ action, open, onClose, onDone }: { action: Mini; open: boolean; onClose: () => void; onDone?: () => void }) {
  const router = useRouter();
  const [notes, setNotes] = React.useState(action.completion_notes ?? "");
  const [busy, setBusy] = React.useState(false);
  return (
    <Dialog open={open} onOpenChange={(o) => !o && onClose()}>
      <DialogContent size="sm" title={`Concluir ${action.code}`} description={action.title}>
        <form onSubmit={async (e) => {
          e.preventDefault();
          setBusy(true);
          const r = await setActionStatusAction(action.id, "concluida", notes);
          setBusy(false);
          if (!r.ok) return toast.error(r.error);
          toast.success(`${action.code} concluída.`);
          onClose();
          onDone?.();
          router.refresh();
        }}>
          <div className="space-y-3 px-6 py-5">
            <div className="flex flex-col gap-1.5">
              <Label htmlFor="conclude-notes">Registro de conclusão</Label>
              <Textarea id="conclude-notes" rows={4} value={notes} onChange={(e) => setNotes(e.target.value)} placeholder="O que foi feito, resultado obtido e como foi verificado." />
            </div>
            {action.evidence_count === 0 && <p className="rounded-lg bg-warning-bg p-3 text-xs text-warning">Esta ação ainda não tem evidências anexadas. Você pode concluir mesmo assim e anexar depois.</p>}
            <p className="text-xs text-ink-muted">A data de conclusão é registrada automaticamente e a alteração fica no histórico.</p>
          </div>
          <DialogFooter>
            <Button type="button" variant="secondary" onClick={onClose}>Cancelar</Button>
            <Button type="submit" loading={busy}><CheckCircle2 />Concluir ação</Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

export function RescheduleDialog({ action, open, onClose, onDone }: { action: Mini; open: boolean; onClose: () => void; onDone?: () => void }) {
  const router = useRouter();
  const [date, setDate] = React.useState(action.due_date ?? "");
  const [reason, setReason] = React.useState("");
  const [busy, setBusy] = React.useState(false);
  return (
    <Dialog open={open} onOpenChange={(o) => !o && onClose()}>
      <DialogContent size="sm" title={`Reprogramar prazo · ${action.code}`} description={`Prazo atual: ${formatDateBR(action.due_date)}`}>
        <form onSubmit={async (e) => {
          e.preventDefault();
          setBusy(true);
          const r = await rescheduleActionAction(action.id, date, reason);
          setBusy(false);
          if (!r.ok) return toast.error(r.error);
          toast.success("Prazo reprogramado.");
          onClose();
          onDone?.();
          router.refresh();
        }}>
          <div className="space-y-4 px-6 py-5">
            <div className="flex flex-col gap-1.5">
              <Label htmlFor="rs-date">Novo prazo</Label>
              <Input id="rs-date" type="date" value={date} onChange={(e) => setDate(e.target.value)} required />
            </div>
            <div className="flex flex-col gap-1.5">
              <Label htmlFor="rs-reason">Motivo</Label>
              <Textarea id="rs-reason" rows={3} value={reason} onChange={(e) => setReason(e.target.value)} required minLength={3} placeholder="Por que o prazo precisa mudar?" />
            </div>
            <p className="text-xs text-ink-muted">O prazo original é preservado e o motivo entra como atualização da ação.</p>
          </div>
          <DialogFooter>
            <Button type="button" variant="secondary" onClick={onClose}>Cancelar</Button>
            <Button type="submit" loading={busy}><CalendarClock />Reprogramar</Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
