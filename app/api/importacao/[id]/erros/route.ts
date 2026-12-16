import { NextResponse } from "next/server";
import { errorReportCsv } from "@/lib/server/importer/run";

export async function GET(_req: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  if (!/^[0-9a-f-]{36}$/i.test(id)) return NextResponse.json({ error: "Identificador inválido." }, { status: 400 });
  const csv = await errorReportCsv(id);
  return new NextResponse(csv, {
    headers: {
      "content-type": "text/csv; charset=utf-8",
      "content-disposition": `attachment; filename="importacao-${id.slice(0, 8)}-erros.csv"`,
      "cache-control": "no-store",
    },
  });
}
