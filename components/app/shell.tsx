"use client";
import * as React from "react";
import Link from "next/link";
import Image from "next/image";
import { usePathname, useRouter } from "next/navigation";
import { Command } from "cmdk";
import { Menu as MenuIcon, Search, Plus, X, ListChecks, ImagePlus, ClipboardCheck, Siren, FileWarning, GraduationCap, CalendarRange, Loader2 } from "lucide-react";
import { NAV, NAV_GROUPS } from "@/lib/nav";
import { Button } from "@/components/ui/button";
import { Menu, MenuContent, MenuItem, MenuLabel, MenuTrigger, MenuSeparator } from "@/components/ui/menu";
import { usePanels } from "./panels";
import { globalSearchAction, type SearchHit } from "@/app/actions/search";
import { cn } from "@/lib/utils";

export function Sidebar({ logoUrl, open, onClose }: { logoUrl: string; open: boolean; onClose: () => void }) {
  const pathname = usePathname();
  const groups = Object.entries(NAV_GROUPS) as [keyof typeof NAV_GROUPS, string][];
  return (
    <>
      <div className={cn("fixed inset-0 z-30 bg-navy/40 lg:hidden", open ? "block" : "hidden")} onClick={onClose} aria-hidden />
      <aside
        className={cn(
          "fixed inset-y-0 left-0 z-40 flex w-64 flex-col border-r border-line bg-white transition-transform lg:translate-x-0",
          open ? "translate-x-0" : "-translate-x-full",
        )}
        aria-label="Navegação principal"
      >
        <div className="flex items-center gap-3 border-b border-line px-5 py-4">
          <Image src={logoUrl} alt="Danone" width={44} height={45} className="h-11 w-auto" priority unoptimized={logoUrl.startsWith("/api/")} />
          <div className="min-w-0 leading-tight">
            <p className="text-[13px] font-semibold text-brand">Gestão Integrada</p>
            <p className="text-[11px] text-ink-muted">Segurança · Qualidade · Canhotos</p>
          </div>
          <button className="ml-auto rounded-md p-1 text-ink-muted lg:hidden" onClick={onClose} aria-label="Fechar menu"><X className="size-4" /></button>
        </div>
        <nav className="flex-1 overflow-y-auto px-3 py-3">
          {groups.map(([g, label]) => (
            <div key={g} className="mb-3">
              <p className="px-2.5 pb-1 text-[10.5px] font-semibold uppercase tracking-[0.08em] text-ink-subtle">{label}</p>
              <ul className="space-y-0.5">
                {NAV.filter((n) => n.group === g).map((n) => {
                  const active = pathname === n.href || pathname.startsWith(`${n.href}/`);
                  return (
                    <li key={n.href}>
                      <Link
                        href={n.href}
                        onClick={onClose}
                        aria-current={active ? "page" : undefined}
                        className={cn(
                          "group relative flex items-center gap-2.5 rounded-lg px-2.5 py-2 text-[13.5px] font-medium text-ink-muted transition-colors hover:bg-brand-50 hover:text-ink",
                          active && "bg-brand-50 text-brand hover:text-brand",
                        )}
                      >
                        {active && <span className="absolute -left-3 top-1.5 bottom-1.5 w-[3px] rounded-r-full bg-brand" aria-hidden />}
                        <n.icon className={cn("size-[17px] shrink-0", active ? "text-brand" : "text-ink-subtle group-hover:text-ink-muted")} aria-hidden />
                        {n.label}
                      </Link>
                    </li>
                  );
                })}
              </ul>
            </div>
          ))}
        </nav>
        <p className="border-t border-line px-5 py-3 text-[11px] text-ink-subtle">Operador: sistema-local</p>
      </aside>
    </>
  );
}

export function Topbar({ onMenu }: { onMenu: () => void }) {
  const pathname = usePathname();
  const item = NAV.find((n) => pathname === n.href || pathname.startsWith(`${n.href}/`));
  const [searchOpen, setSearchOpen] = React.useState(false);
  React.useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "k") {
        e.preventDefault();
        setSearchOpen((v) => !v);
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);
  return (
    <header className="no-print sticky top-0 z-20 flex h-16 items-center gap-3 border-b border-line bg-white/90 px-4 backdrop-blur sm:px-6">
      <Button variant="ghost" size="icon" className="lg:hidden" onClick={onMenu} aria-label="Abrir menu"><MenuIcon /></Button>
      <div className="min-w-0">
        <h1 className="truncate text-[17px] font-semibold text-ink">{item?.label ?? "Danone"}</h1>
        {item && <p className="hidden truncate text-xs text-ink-muted sm:block">{item.description}</p>}
      </div>
      <div className="ml-auto flex items-center gap-2">
        <button
          type="button"
          onClick={() => setSearchOpen(true)}
          className="hidden h-9 w-64 cursor-pointer items-center gap-2 rounded-lg border border-line bg-muted px-3 text-sm text-ink-subtle hover:border-line-strong md:flex"
        >
          <Search className="size-4" aria-hidden />
          Buscar…
          <kbd className="ml-auto rounded border border-line bg-white px-1.5 text-[10px] font-medium text-ink-muted">Ctrl K</kbd>
        </button>
        <Button variant="ghost" size="icon" className="md:hidden" onClick={() => setSearchOpen(true)} aria-label="Buscar"><Search /></Button>
        <QuickActions />
      </div>
      <GlobalSearch open={searchOpen} onClose={() => setSearchOpen(false)} />
    </header>
  );
}

function QuickActions() {
  const panels = usePanels();
  const router = useRouter();
  return (
    <Menu>
      <MenuTrigger asChild>
        <Button><Plus /><span className="hidden sm:inline">Ação rápida</span></Button>
      </MenuTrigger>
      <MenuContent>
        <MenuLabel>Registrar</MenuLabel>
        <MenuItem onSelect={() => panels.openForm({ key: "actions" })}><ListChecks />Nova ação</MenuItem>
        <MenuItem onSelect={() => panels.openEvidenceUpload()}><ImagePlus />Nova evidência</MenuItem>
        <MenuItem onSelect={() => panels.openForm({ key: "safety_inspections" })}><ClipboardCheck />Nova inspeção de segurança</MenuItem>
        <MenuItem onSelect={() => panels.openForm({ key: "quality_inspections" })}><ClipboardCheck />Nova inspeção de qualidade</MenuItem>
        <MenuItem onSelect={() => panels.openForm({ key: "incidents" })}><Siren />Nova ocorrência</MenuItem>
        <MenuItem onSelect={() => panels.openForm({ key: "pending" })}><FileWarning />Nova pendência</MenuItem>
        <MenuItem onSelect={() => panels.openForm({ key: "safety_trainings" })}><GraduationCap />Novo treinamento</MenuItem>
        <MenuSeparator />
        <MenuItem onSelect={() => router.push("/semanal")}><CalendarRange />Novo registro semanal</MenuItem>
      </MenuContent>
    </Menu>
  );
}

function GlobalSearch({ open, onClose }: { open: boolean; onClose: () => void }) {
  const [q, setQ] = React.useState("");
  const [hits, setHits] = React.useState<SearchHit[]>([]);
  const [loading, setLoading] = React.useState(false);
  const router = useRouter();
  const panels = usePanels();
  React.useEffect(() => {
    if (q.trim().length < 2) { setHits([]); return; }
    setLoading(true);
    const h = setTimeout(async () => {
      const r = await globalSearchAction(q);
      setLoading(false);
      if (r.ok) setHits(r.data);
    }, 220);
    return () => clearTimeout(h);
  }, [q]);
  const go = (hit: SearchHit) => {
    onClose();
    if (hit.resourceKey) panels.openRecord(hit.resourceKey, hit.id);
    else if (hit.href) router.push(hit.href);
  };
  const groups = hits.reduce<Record<string, SearchHit[]>>((acc, h) => ((acc[h.label] ??= []).push(h), acc), {});
  return (
    <Command.Dialog open={open} onOpenChange={(o) => !o && onClose()} shouldFilter={false} label="Busca global"
      overlayClassName="fixed inset-0 z-40 bg-navy/35 backdrop-blur-[2px]"
      contentClassName="fixed left-1/2 top-[12vh] z-50 w-[calc(100%-2rem)] max-w-2xl -translate-x-1/2 overflow-hidden rounded-xl border border-line bg-white shadow-2xl">
      <div className="flex items-center gap-2 border-b border-line px-4">
        <Search className="size-4 text-ink-subtle" aria-hidden />
        <Command.Input value={q} onValueChange={setQ} placeholder="Buscar tema, ação, transportadora, NF, evidência, atividade…" className="h-12 flex-1 bg-transparent text-sm outline-none" />
        {loading && <Loader2 className="size-4 animate-spin text-ink-subtle" />}
      </div>
      <Command.List className="max-h-[60vh] overflow-y-auto p-2">
        {q.trim().length >= 2 && !loading && <Command.Empty className="py-10 text-center text-sm text-ink-muted">Nenhum resultado para “{q}”.</Command.Empty>}
        {q.trim().length < 2 && <p className="py-10 text-center text-sm text-ink-muted">Digite ao menos 2 caracteres.</p>}
        {Object.entries(groups).map(([label, items]) => (
          <Command.Group key={label} heading={label} className="mb-1 [&_[cmdk-group-heading]]:px-2 [&_[cmdk-group-heading]]:py-1.5 [&_[cmdk-group-heading]]:text-[11px] [&_[cmdk-group-heading]]:font-semibold [&_[cmdk-group-heading]]:uppercase [&_[cmdk-group-heading]]:tracking-wide [&_[cmdk-group-heading]]:text-ink-subtle">
            {items.map((h) => (
              <Command.Item key={`${h.kind}-${h.id}`} value={`${h.kind}-${h.id}`} onSelect={() => go(h)}
                className="flex cursor-pointer items-center gap-3 rounded-md px-2 py-2 text-sm data-[selected=true]:bg-brand-50">
                <span className="flex-1 truncate">{h.title}</span>
                {h.subtitle && <span className="truncate text-xs text-ink-muted">{h.subtitle}</span>}
              </Command.Item>
            ))}
          </Command.Group>
        ))}
      </Command.List>
    </Command.Dialog>
  );
}

export function AppFrame({ logoUrl, children }: { logoUrl: string; children: React.ReactNode }) {
  const [open, setOpen] = React.useState(false);
  return (
    <div className="min-h-screen">
      <Sidebar logoUrl={logoUrl} open={open} onClose={() => setOpen(false)} />
      <div className="lg:pl-64">
        <Topbar onMenu={() => setOpen(true)} />
        <main className="mx-auto max-w-[1440px] px-4 py-6 sm:px-6 lg:px-8">{children}</main>
      </div>
    </div>
  );
}
