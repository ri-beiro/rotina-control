import { notFound } from "next/navigation";
import { z } from "zod";
import { getActionFull } from "@/lib/server/action-plan";
import { todayISO } from "@/lib/domain/dates";
import { ActionDetailView } from "@/components/actions/action-detail";

export const metadata = { title: "Ação" };

export default async function ActionPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  if (!z.string().uuid().safeParse(id).success) notFound();
  const data = await getActionFull(id);
  if (!data) notFound();
  return <ActionDetailView data={JSON.parse(JSON.stringify(data))} today={todayISO()} />;
}
