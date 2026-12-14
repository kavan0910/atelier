import { Suspense } from "react";
import { connection } from "next/server";
import type { Metadata } from "next";
import { requireUser } from "@/lib/server/session";
import { withAiUser } from "@/lib/ai/provider";
import { listItems } from "@/lib/wardrobe/queries";
import { getTodaysBatch } from "@/lib/stylist/compose";
import { getDayContext } from "@/lib/calendar";
import { TodayView } from "@/components/today/today-view";
import { getProfile } from "@/lib/auth/profile";
import { parseTodayLocation } from "@/lib/weather/location-pref";
import { ownedFragrances } from "@/lib/fragrance/service";
import { Spinner } from "@/components/ui/spinner";
import { Stage } from "@/components/studio";

export const metadata: Metadata = { title: "Today, Atelier" };

export default function TodayPage() {
  return (
    <Suspense
      fallback={
        <main className="pb-12 md:px-6 lg:px-10">
          <h1 className="display px-4 pt-3 text-title text-ink md:px-0 md:pt-6">Today&rsquo;s looks</h1>
          <Stage className="mt-6 grid h-[max(440px,calc(100dvh-340px))] place-items-center max-md:rounded-none! md:h-[max(540px,calc(100dvh-232px))]">
            <Spinner label="Loading today" />
          </Stage>
        </main>
      }
    >
      <Today />
    </Suspense>
  );
}

async function Today() {
  await connection(); // request-time only: reads the clock and synchronous SQLite
  const user = await requireUser();
  const ownedCount = listItems(user.id, { status: "owned" }).length;
  // The client re-checks the date and ignores the batch if its day differs.
  const initialBatch = withAiUser(user.id, () => getTodaysBatch(user.id));
  // Calendar context for the server's local day; the client ignores it if its own date differs.
  const now = new Date();
  const date = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, "0")}-${String(now.getDate()).padStart(2, "0")}`;
  const day = getDayContext(user.id, date);
  const primary = day.events.find((e) => e.id === day.primaryEventId) ?? null;
  return (
    <TodayView
      ownedCount={ownedCount}
      initialBatch={initialBatch}
      savedLocation={parseTodayLocation(getProfile(user.id).settings?.todayLocation)}
      fragrances={await ownedFragrances(user.id)}
      calendar={{
        date,
        primaryOccasion: day.primaryOccasion,
        primaryEvent: primary && { title: primary.title, startsAt: primary.startsAt, allDay: primary.allDay },
        attendeeCount: day.attendees.length,
      }}
    />
  );
}
