import "server-only";
/**
 * Morning look push. Runs every 5 minutes; for each user with settings.morningPush it fires once per
 * local day at/after their chosen time: generates today's looks (day's primary occasion + home-city
 * weather + attendees for seen-by) and pushes "Today: <safe look>" linking to /today.
 * Register in src/lib/server/jobs.ts.
 */
import { db, schema } from "@/lib/db/client";
import type { Job } from "@/lib/server/scheduler";
import { generateLooks } from "@/lib/stylist/compose";
import { getDayContext } from "@/lib/calendar";
import { homeWeatherFor } from "@/lib/calendar/planning";
import { alreadyNotified, notify } from "./index";
import { morningCopy, morningDue } from "./morning";
import { withAiUser } from "@/lib/ai/usage";

export async function runMorningPushes(now = Date.now()): Promise<number> {
  const profiles = db.select({ userId: schema.profiles.userId, settings: schema.profiles.settings }).from(schema.profiles).all();
  let sent = 0;
  for (const p of profiles) {
    const cfg = p.settings?.morningPush;
    if (!cfg?.time || !cfg.timezone) continue;
    const due = morningDue(now, cfg, (key) => alreadyNotified(p.userId, key));
    if (!due.due) continue;
    try {
      await withAiUser(p.userId, () => sendMorningLook(p.userId, due.localDate, due.dedupeKey));
      sent++;
    } catch (e) {
      console.error(`[morning-push] ${p.userId}:`, e instanceof Error ? e.message : e);
    }
  }
  return sent;
}

export async function sendMorningLook(userId: string, date: string, dedupeKey = `morning:${date}`): Promise<void> {
  const day = getDayContext(userId, date);
  const occasion = day.primaryOccasion ?? "casual";
  const { location, weather } = await homeWeatherFor(userId, date);
  const batch = await generateLooks(userId, { date, occasion, location, weather, attendees: day.attendees });
  const safe = batch.looks.find((l) => l.tier === "safe") ?? batch.looks[0];
  const names = (safe?.items ?? [])
    .filter((i) => !["accessory", "jewellery", "watch", "bag"].includes(i.categoryGroup))
    .map((i) => i.name);
  const primary = day.events.find((e) => e.id === day.primaryEventId);
  const copy = morningCopy({ names, occasion, tempC: weather?.feelsLikeC, eventTitle: primary?.title ?? null });
  await notify(userId, { kind: "morning", ...copy, url: "/today", dedupeKey });
}

export const morningJob: Job = {
  name: "morning-push",
  everyMs: 5 * 60 * 1000,
  run: async () => {
    await runMorningPushes();
  },
};
