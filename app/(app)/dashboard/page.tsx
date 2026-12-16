import { dashboardData } from "@/lib/server/indicators";
import { frontParam, periodParams, type SP } from "@/lib/server/params";
import { DashboardView } from "@/components/dashboard/dashboard-view";

export const metadata = { title: "Dashboard" };

export default async function DashboardPage({ searchParams }: { searchParams: Promise<SP> }) {
  const sp = await searchParams;
  const front = frontParam(sp);
  const period = periodParams(sp);
  const data = await dashboardData(front, period);
  return <DashboardView data={JSON.parse(JSON.stringify(data))} front={front ?? null} period={period} />;
}
