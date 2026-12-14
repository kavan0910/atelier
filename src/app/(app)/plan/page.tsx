import { Suspense } from "react";
import { connection } from "next/server";
import type { Metadata } from "next";
import { requireUser } from "@/lib/server/session";
import { getProfile } from "@/lib/auth/profile";
import { listItems } from "@/lib/wardrobe/queries";
import { toItemDTO } from "@/lib/stylist/compose";
import { toLocalDate } from "@/lib/stylist/rules";
import { getAgenda, listCalendars } from "@/lib/calendar";
import { getPlannedLooks, wearHistory } from "@/lib/calendar/planning";
import { listTrips } from "@/lib/packing";
import { PlanScreen } from "@/components/plan/plan-screen";
import { Spinner } from "@/components/ui";

export const metadata: Metadata = { title: "Plan, Atelier" };

async function Plan() {
  await connection(); // better-sqlite3 is synchronous: keep these reads out of prerendering
  const user = await requireUser();
  const today = toLocalDate(new Date().getTime());
  const agenda = getAgenda(user.id, today);
  const planned = getPlannedLooks(user.id, [...new Set(agenda.flatMap((d) => d.events.map((e) => e.id)))]);
  const profile = getProfile(user.id);
  return (
    <PlanScreen
      today={today}
      agenda={agenda}
      planned={planned}
      calendars={listCalendars(user.id)}
      trips={listTrips(user.id)}
      history={wearHistory(user.id, 90, today)}
      wardrobe={listItems(user.id, { status: "owned" }).map(toItemDTO)}
      hasHomeCity={!!profile.settings.homeCity}
    />
  );
}

export default function PlanPage() {
  return (
    <Suspense
      fallback={
        <main className="mx-auto w-full max-w-[1680px] px-4 pt-6 md:px-10 md:pt-10 xl:px-16">
          <h1 className="display mt-6 text-hero text-ink">Plan</h1>
          <p className="mt-3 text-body text-ink-3">Loading your calendar and trips</p>
          <div className="mt-12 grid place-items-center">
            <Spinner size={28} label="Loading plan" />
          </div>
        </main>
      }
    >
      <Plan />
    </Suspense>
  );
}
