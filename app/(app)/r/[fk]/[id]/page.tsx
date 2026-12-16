import { notFound, redirect } from "next/navigation";
import { z } from "zod";
import { locateRecord } from "@/lib/server/locate";

export default async function LocatePage({ params }: { params: Promise<{ fk: string; id: string }> }) {
  const { fk, id } = await params;
  if (!z.string().uuid().safeParse(id).success) notFound();
  const href = await locateRecord(fk, id);
  if (!href) notFound();
  redirect(href);
}
