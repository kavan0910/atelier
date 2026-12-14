import { Suspense } from "react";
import type { Metadata } from "next";
import { requireUser } from "@/lib/server/session";
import { CaptureFlow } from "@/components/capture/capture-flow";
import { Spinner } from "@/components/ui/spinner";

export const metadata: Metadata = { title: "Capture all angles, Atelier" };

type SearchParams = Promise<Record<string, string | string[] | undefined>>;

/** Where "back" goes, by entry point. Only known values, never a free URL. */
const BACK: Record<string, { href: string; label: string }> = {
  me: { href: "/me", label: "Back to Me" },
  onboarding: { href: "/onboarding?step=3", label: "Back to setup" },
};

export default function CapturePage({ searchParams }: { searchParams: SearchParams }) {
  return (
    <Suspense
      fallback={
        <main className="grid min-h-[60dvh] place-items-center">
          <Spinner label="Loading" />
        </main>
      }
    >
      <Capture searchParams={searchParams} />
    </Suspense>
  );
}

async function Capture({ searchParams }: { searchParams: SearchParams }) {
  await requireUser();
  const raw = (await searchParams).from;
  const back = BACK[Array.isArray(raw) ? raw[0] ?? "" : raw ?? ""] ?? BACK.me;
  return <CaptureFlow backHref={back.href} backLabel={back.label} />;
}
