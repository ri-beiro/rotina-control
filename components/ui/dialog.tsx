"use client";
import * as React from "react";
import { Dialog as D } from "radix-ui";
import { X } from "lucide-react";
import { cn } from "@/lib/utils";

export const Dialog = D.Root;
export const DialogTrigger = D.Trigger;
export const DialogClose = D.Close;

export function DialogContent({
  className, children, title, description, size = "md", side,
}: {
  className?: string; children: React.ReactNode; title: React.ReactNode; description?: React.ReactNode;
  size?: "sm" | "md" | "lg" | "xl"; side?: "right";
}) {
  const widths = { sm: "max-w-md", md: "max-w-2xl", lg: "max-w-4xl", xl: "max-w-6xl" };
  return (
    <D.Portal>
      <D.Overlay className="fixed inset-0 z-40 bg-[#0b2545]/35 backdrop-blur-[2px] data-[state=open]:animate-in data-[state=open]:fade-in" />
      <D.Content
        className={cn(
          "fixed z-50 flex flex-col bg-white shadow-2xl focus:outline-none",
          side === "right"
            ? "inset-y-0 right-0 h-full w-full border-l border-line sm:max-w-2xl"
            : cn("left-1/2 top-1/2 max-h-[92vh] w-[calc(100%-1.5rem)] -translate-x-1/2 -translate-y-1/2 rounded-xl border border-line", widths[size]),
          className,
        )}
        onOpenAutoFocus={(e) => side === "right" && e.preventDefault()}
      >
        <div className="flex items-start justify-between gap-4 border-b border-line px-6 py-4">
          <div className="min-w-0">
            <D.Title className="text-base font-semibold text-ink">{title}</D.Title>
            {description ? <D.Description className="mt-0.5 text-[13px] text-ink-muted">{description}</D.Description> : <D.Description className="sr-only">Detalhes</D.Description>}
          </div>
          <D.Close className="rounded-md p-1.5 text-ink-muted hover:bg-muted hover:text-ink cursor-pointer" aria-label="Fechar">
            <X className="size-4" />
          </D.Close>
        </div>
        <div className="min-h-0 flex-1 overflow-y-auto">{children}</div>
      </D.Content>
    </D.Portal>
  );
}

export function DialogFooter({ className, children }: { className?: string; children: React.ReactNode }) {
  return <div className={cn("sticky bottom-0 flex items-center justify-end gap-2 border-t border-line bg-white px-6 py-3", className)}>{children}</div>;
}
