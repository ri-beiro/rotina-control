import type { SP } from "@/lib/server/params";
import { FrontModule } from "@/components/front/front-module";

export const metadata = { title: "Qualidade" };

export default async function Page({ searchParams }: { searchParams: Promise<SP> }) {
  return <FrontModule front="qualidade" sp={await searchParams} />;
}
