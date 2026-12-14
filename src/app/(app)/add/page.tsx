import { Suspense } from "react";
import { connection } from "next/server";
import type { Metadata } from "next";
import { requireUser } from "@/lib/server/session";
import { aiStatus, withAiUser } from "@/lib/ai/provider";
import { listPending } from "@/lib/wardrobe/queries";
import { AddScreen, type AddMode } from "@/components/wardrobe/add-screen";
import { imageUrl, safeNext } from "@/lib/wardrobe/constants";
import { Spinner } from "@/components/ui";

export const metadata: Metadata = { title: "Add a piece, Atelier" };

const MODES: AddMode[] = ["single", "bulk", "link", "outfit"];
type SP = Promise<Record<string, string | string[] | undefined>>;
const one = (v: string | string[] | undefined) => (Array.isArray(v) ? v[0] : v);

async function AddContent({ searchParams }: { searchParams: SP }) {
  const sp = await searchParams;
  await connection();
  const user = await requireUser();
  const m = one(sp.mode);
  const mode: AddMode = MODES.includes(m as AddMode) ? (m as AddMode) : "single";
  const waiting = listPending(user.id);
  const pending = waiting.slice(0, 8).map((i) => ({ id: i.id, name: i.name || i.category, src: imageUrl(i.cutoutImage) ?? imageUrl(i.originalImage), hex: i.colors[0]?.hex ?? null }));
  return <AddScreen mode={mode} next={safeNext(one(sp.next))} pendingCount={waiting.length} pending={pending} aiOn={withAiUser(user.id, () => aiStatus().text !== null)} />;
}

/** /add?mode=single|bulk|link|outfit&next=/path. Every route ends in the review queue, then returns to `next`. */
export default function AddPage({ searchParams }: { searchParams: SP }) {
  return (
    <Suspense
      fallback={
        <main className="w-full px-4 pt-6 md:px-10 md:pt-10" aria-busy="true">
          <p className="hud">New piece</p>
          <h1 className="display mt-2 text-hero text-ink">Add a piece</h1>
          <div className="studio-stage mt-10 grid min-h-[420px] place-items-center rounded-stage">
            <Spinner size={28} label="Loading" />
          </div>
        </main>
      }
    >
      <AddContent searchParams={searchParams} />
    </Suspense>
  );
}
