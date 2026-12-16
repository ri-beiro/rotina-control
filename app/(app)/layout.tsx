import { AppFrame } from "@/components/app/shell";
import { LookupsProvider } from "@/components/app/lookups-context";
import { PanelsProvider } from "@/components/app/panels";
import { ConfirmProvider } from "@/components/app/confirm";
import { loadLookups } from "@/lib/server/lookups";

export const dynamic = "force-dynamic";

export default async function AppLayout({ children }: { children: React.ReactNode }) {
  const lookups = await loadLookups();
  const logoUrl = lookups.branding.logo_path ? "/api/brand/logo" : "/brand/danone-logo.png";
  return (
    <LookupsProvider value={JSON.parse(JSON.stringify(lookups))}>
      <ConfirmProvider>
        <PanelsProvider>
          <AppFrame logoUrl={logoUrl}>{children}</AppFrame>
        </PanelsProvider>
      </ConfirmProvider>
    </LookupsProvider>
  );
}
