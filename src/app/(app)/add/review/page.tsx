import { Suspense } from "react";
import { connection } from "next/server";
import type { Metadata } from "next";
import { requireUser } from "@/lib/server/session";
import { listPending } from "@/lib/wardrobe/queries";
import { ReviewQueue } from "@/components/wardrobe/review-queue";
import { safeNext } from "@/lib/wardrobe/constants";
import { Spinner } from "@/components/ui";

export const metadata: Metadata = { title: "Review new pieces, Atelier" };

type SP = Promise<Record<string, string | string[] | undefined>>;
const one = (v: string | string[] | undefined) => (Array.isArray(v) ? v[0] : v);

async function Queue({ searchParams }: { searchParams: SP }) {
  const sp = await searchParams;
  await connection();
  const user = await requireUser();
  const intent = one(sp.linkIntent);
  // Oldest first, so pieces are reviewed in the order they were added.
  const pending = listPending(user.id).reverse();
  // Keyed by the pending ids: the router keeps a visited page's client state alive, so without the key a second visit
  // after reviewing showed the old, finished queue ("0 kept, 1 discarded") instead of the newly added pieces.
  return (
    <ReviewQueue
      key={pending.map((p) => p.id).join(",") || "empty"}
      initial={pending}
      next={safeNext(one(sp.next))}
      linkIntent={intent === "owned" || intent === "wishlist" ? intent : null}
    />
  );
}

export default function ReviewPage({ searchParams }: { searchParams: SP }) {
  return (
    <main className="w-full px-4 pb-24 pt-6 md:px-10 md:pt-10">
      <p className="hud">Add a piece</p>
      <h1 className="display mt-2 text-title text-ink">Review new pieces</h1>
      <p className="mt-2 max-w-[36rem] text-body text-ink-2">Keep a piece to hang it in your wardrobe or wishlist. Discard the ones you do not want.</p>
      <div className="mt-8">
        <Suspense fallback={<div className="studio-stage grid min-h-[50dvh] place-items-center rounded-stage"><Spinner size={28} label="Loading the review queue" /></div>}>
          <Queue searchParams={searchParams} />
        </Suspense>
      </div>
    </main>
  );
}
