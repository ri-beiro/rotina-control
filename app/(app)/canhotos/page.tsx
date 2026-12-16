import type { SP } from "@/lib/server/params";
import { FrontModule } from "@/components/front/front-module";

export const metadata = { title: "Canhotos" };

export default async function Page({ searchParams }: { searchParams: Promise<SP> }) {
  return <FrontModule front="canhotos" exclude={["carriers"]} sp={await searchParams} />;
}
