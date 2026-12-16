"use client";
import * as React from "react";
import { DropdownMenu as M, Tabs as T, Tooltip as TT, Popover as P } from "radix-ui";
import { cn } from "@/lib/utils";

export const Menu = M.Root;
export const MenuTrigger = M.Trigger;
export function MenuContent({ className, align = "end", children }: { className?: string; align?: "start" | "end" | "center"; children: React.ReactNode }) {
  return (
    <M.Portal>
      <M.Content align={align} sideOffset={6} className={cn("z-50 min-w-48 rounded-lg border border-line bg-white p-1 shadow-lg", className)}>
        {children}
      </M.Content>
    </M.Portal>
  );
}
export function MenuItem({ className, ...props }: React.ComponentProps<typeof M.Item>) {
  return <M.Item className={cn("flex cursor-pointer select-none items-center gap-2 rounded-md px-2.5 py-2 text-sm text-ink outline-none data-[highlighted]:bg-brand-50 data-[disabled]:opacity-50 [&_svg]:size-4 [&_svg]:text-ink-muted", className)} {...props} />;
}
export function MenuLabel({ children }: { children: React.ReactNode }) {
  return <M.Label className="px-2.5 pb-1 pt-2 text-[11px] font-semibold uppercase tracking-wide text-ink-subtle">{children}</M.Label>;
}
export const MenuSeparator = () => <M.Separator className="my-1 h-px bg-line" />;

export const Tabs = T.Root;
export function TabsList({ className, children }: { className?: string; children: React.ReactNode }) {
  return <T.List className={cn("flex gap-1 overflow-x-auto border-b border-line", className)}>{children}</T.List>;
}
export function TabsTrigger({ className, ...props }: React.ComponentProps<typeof T.Trigger>) {
  return (
    <T.Trigger
      className={cn("-mb-px cursor-pointer whitespace-nowrap border-b-2 border-transparent px-3 py-2.5 text-sm font-medium text-ink-muted transition-colors hover:text-ink data-[state=active]:border-brand data-[state=active]:text-brand", className)}
      {...props}
    />
  );
}
export const TabsContent = T.Content;

export function Tooltip({ content, children }: { content: React.ReactNode; children: React.ReactNode }) {
  return (
    <TT.Provider delayDuration={300}>
      <TT.Root>
        <TT.Trigger asChild>{children}</TT.Trigger>
        <TT.Portal>
          <TT.Content sideOffset={6} className="z-50 max-w-xs rounded-md bg-navy px-2.5 py-1.5 text-xs text-white shadow-lg">
            {content}
          </TT.Content>
        </TT.Portal>
      </TT.Root>
    </TT.Provider>
  );
}

export const Popover = P.Root;
export const PopoverTrigger = P.Trigger;
export function PopoverContent({ className, children, align = "start" }: { className?: string; children: React.ReactNode; align?: "start" | "end" }) {
  return (
    <P.Portal>
      <P.Content align={align} sideOffset={6} className={cn("z-50 rounded-lg border border-line bg-white p-3 shadow-lg", className)}>
        {children}
      </P.Content>
    </P.Portal>
  );
}
