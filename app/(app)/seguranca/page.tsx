import type { SP } from "@/lib/server/params";
import { FrontModule } from "@/components/front/front-module";

export const metadata = { title: "Segurança" };

export default async function Page({ searchParams }: { searchParams: Promise<SP> }) {
  return <FrontModule front="seguranca" sp={await searchParams} />;
}
