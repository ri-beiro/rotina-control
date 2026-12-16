"use server";
import { revalidatePath } from "next/cache";
import { z } from "zod";
import { runAction } from "@/lib/server/action";
import { copyPlanning, createWeek, updateTracking, weekTrackingHistory } from "@/lib/server/weekly";
import { evidenceForRecord } from "@/lib/server/evidence";
import { sql } from "@/lib/server/db";

const uuid = z.string().uuid();

export async function createWeekAction(weekStart: string) {
  return runAction("weekly:create", async () => {
    const r = await createWeek(weekStart);
    revalidatePath("/", "layout");
    return r;
  });
}

export async function copyPlanningAction(fromWeek: string, toWeek: string, overwrite: boolean) {
  return runAction("weekly:copy", async () => {
    const r = await copyPlanning(fromWeek, toWeek, overwrite);
    revalidatePath("/", "layout");
    return r;
  });
}

export async function updateTrackingAction(id: string, values: unknown) {
  return runAction("weekly:update", async () => {
    await updateTracking(uuid.parse(id), values);
    revalidatePath("/", "layout");
  });
}

export async function trackingDetailAction(id: string) {
  return runAction("weekly:detail", async () => {
    const tid = uuid.parse(id);
    const s = sql();
    const [evidence, actions, history, prev] = await Promise.all([
      evidenceForRecord("weekly_tracking_id", tid),
      s`select id, code, title, status, due_date, owner_name from action_plans
         where deleted_at is null and (origin_weekly_tracking_id = ${tid}
           or (theme_id = (select theme_id from weekly_tracking where id = ${tid}) and status <> 'concluida'))
         order by opened_on desc`,
      weekTrackingHistory(tid),
      s`select w.planned, w.actual, w.planned_text, w.actual_text, w.manual_percent, w.status, p.week_start
          from weekly_tracking w join weekly_periods p on p.id = w.weekly_period_id
         where w.theme_id = (select theme_id from weekly_tracking where id = ${tid})
           and p.week_start < (select p2.week_start from weekly_tracking w2 join weekly_periods p2 on p2.id = w2.weekly_period_id where w2.id = ${tid})
         order by p.week_start desc limit 4`,
    ]);
    return JSON.parse(JSON.stringify({ evidence, actions, history, previous: prev }));
  }, { rateLimit: false });
}
