"use client";
import * as React from "react";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { Plus, ChevronDown } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Menu, MenuContent, MenuItem, MenuTrigger } from "@/components/ui/menu";
import { usePanels } from "@/components/app/panels";
import { getResource } from "@/lib/resources/registry";
import { cn } from "@/lib/utils";

export function FrontTabs({ tabs, active }: { tabs: { key: string; label: string }[]; active: string }) {
  const params = useSearchParams();
  const keep = new URLSearchParams();
  for (const k of ["de", "ate"]) { const v = params.get(k); if (v) keep.set(k, v); }
  return (
    <nav aria-label="Seções" className="-mx-1 overflow-x-auto">
      <ul className="flex min-w-max gap-1 border-b border-line px-1">
        {tabs.map((t) => {
          const q = new URLSearchParams(keep);
          if (t.key !== "visao") q.set("aba", t.key);
          const qs = q.toString();
          return (
            <li key={t.key}>
              <Link href={qs ? `?${qs}` : "?"} scroll={false} aria-current={t.key === active ? "page" : undefined}
                className={cn("-mb-px inline-flex h-10 items-center border-b-2 px-3 text-[13px] font-medium transition",
                  t.key === active ? "border-brand text-brand" : "border-transparent text-ink-muted hover:text-ink")}>
                {t.label}
              </Link>
            </li>
          );
        })}
      </ul>
    </nav>
  );
}

export function NewRecordButtons({ keys }: { keys: string[] }) {
  const panels = usePanels();
  return (
    <Menu>
      <MenuTrigger asChild><Button><Plus />Registrar<ChevronDown /></Button></MenuTrigger>
      <MenuContent>
        {keys.map((k) => <MenuItem key={k} onSelect={() => panels.openForm({ key: k })}>{getResource(k).singular} · {getResource(k).title}</MenuItem>)}
      </MenuContent>
    </Menu>
  );
}
