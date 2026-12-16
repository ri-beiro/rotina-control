import * as React from "react";
import { cn } from "@/lib/utils";
import type { Tone } from "@/lib/domain/labels";

const tones: Record<Tone, string> = {
  neutral: "bg-slate-100 text-slate-700 ring-slate-200",
  info: "bg-info-bg text-info ring-brand-200",
  brand: "bg-brand-50 text-brand-700 ring-brand-100",
  success: "bg-success-bg text-success ring-emerald-200",
  warning: "bg-warning-bg text-warning ring-amber-200",
  danger: "bg-danger-bg text-danger ring-rose-200",
};

export function Badge({ tone = "neutral", className, dot, ...props }: React.HTMLAttributes<HTMLSpanElement> & { tone?: Tone; dot?: boolean }) {
  return (
    <span
      className={cn("inline-flex items-center gap-1.5 whitespace-nowrap rounded-full px-2 py-0.5 text-xs font-medium ring-1 ring-inset", tones[tone], className)}
      {...props}
    >
      {dot && <span className="size-1.5 rounded-full bg-current" aria-hidden />}
      {props.children}
    </span>
  );
}

export function FrontBadge({ code }: { code: string | null | undefined }) {
  if (!code) return <span className="text-xs font-medium text-ink-subtle">Transversal</span>;
  const label = code === "seguranca" ? "Segurança" : code === "qualidade" ? "Qualidade" : "Canhotos";
  return (
    <span className="inline-flex items-center gap-1.5 text-xs font-medium text-ink">
      <span className="size-2 rounded-full" style={{ background: `var(--front-${code})` }} aria-hidden />
      {label}
    </span>
  );
}
