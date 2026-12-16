import * as React from "react";
import { cn } from "@/lib/utils";

export function PageHeader({ title, description, actions, className }: { title?: React.ReactNode; description?: React.ReactNode; actions?: React.ReactNode; className?: string }) {
  return (
    <div className={cn("mb-5 flex flex-wrap items-end justify-between gap-3", className)}>
      <div className="min-w-0">
        {title && <h2 className="text-xl font-semibold tracking-tight text-ink">{title}</h2>}
        {description && <p className="mt-1 text-sm text-ink-muted">{description}</p>}
      </div>
      {actions && <div className="flex flex-wrap items-center gap-2">{actions}</div>}
    </div>
  );
}

export function Kpi({ label, value, hint, tone = "default", href, onClick, empty }: {
  label: string; value: React.ReactNode; hint?: React.ReactNode; tone?: "default" | "danger" | "warning" | "success" | "brand";
  href?: string; onClick?: () => void; empty?: boolean;
}) {
  const tones = { default: "text-ink", danger: "text-danger", warning: "text-warning", success: "text-success", brand: "text-brand" };
  const Comp: React.ElementType = href ? "a" : onClick ? "button" : "div";
  return (
    <Comp href={href} onClick={onClick} type={onClick ? "button" : undefined}
      className={cn("group flex flex-col rounded-card border border-line bg-white p-4 text-left shadow-[0_1px_2px_rgba(15,27,45,0.04)]", (href || onClick) && "cursor-pointer transition hover:border-brand-200 hover:shadow-[0_4px_16px_rgba(0,94,184,0.08)]")}>
      <span className="text-[12.5px] font-medium text-ink-muted">{label}</span>
      <span className={cn("mt-1.5 text-[26px] font-semibold leading-none tracking-tight tabular", empty ? "text-ink-subtle" : tones[tone])}>{value}</span>
      {hint && <span className="mt-2 text-xs text-ink-muted">{hint}</span>}
    </Comp>
  );
}
