"use client";
import { useCallback, useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import type { StoreDTO, StoresData } from "@/lib/stores/dto";
import { PlusIcon, RefreshIcon, TrashIcon } from "@/components/room";
import { Button, Chip, Spinner, cn, inputClass } from "@/components/ui";
import { PickCard, pickEntry } from "./pick-card";
import { ProductView } from "./product-view";
import * as api from "./stores-api";
import { formatMoney } from "@/lib/money/currency";
import { FragranceCollection } from "./fragrance-collection";

export function ago(ms: number, now: number): string {
  const m = Math.round((now - ms) / 60_000);
  if (m < 1) return "just now";
  if (m < 60) return `${m} ${m === 1 ? "minute" : "minutes"} ago`;
  const h = Math.round(m / 60);
  if (h < 48) return `${h} ${h === 1 ? "hour" : "hours"} ago`;
  return `${Math.round(h / 24)} days ago`;
}

const SKIP_COPY: Record<string, string> = {
  recent: "was checked a few minutes ago",
  daily_cap: "will be checked tomorrow, today's searches are used up",
  refresh_cap: "is next in line",
  paused: "is paused",
};

/**
 * "Your stores": shopping sites the owner added. Each store is a grid of picks Atelier found there that suit them
 * (colour, wardrobe gaps, sizes) at a good price. Searches run on the server; this polls while one is running.
 */
export function StoreSection({ initial }: { initial: StoresData }) {
  const router = useRouter();
  const [data, setData] = useState(initial);
  const [input, setInput] = useState("");
  const [adding, setAdding] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [finding, setFinding] = useState(false);
  const refreshing = data.stores.some((s) => s.status === "refreshing");
  const clothing = data.stores.filter((s) => s.kind === "clothing");
  const ready = !data.aiMissing;

  // Poll while a search runs. Stops by itself when every store has settled.
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  useEffect(() => {
    if (!refreshing) return;
    timer.current = setTimeout(async () => {
      try {
        const next = await api.getStores();
        setData(next);
        if (!next.stores.some((s) => s.status === "refreshing"))
          router.refresh();
      } catch {
        // keep the last state; the next render retries
      }
    }, 4000);
    return () => {
      if (timer.current) clearTimeout(timer.current);
    };
  }, [refreshing, data, router]);

  const add = async (value: string) => {
    const v = value.trim();
    if (!v) return setError("Type a store name or its web address.");
    setAdding(v);
    setError(null);
    setNotice(null);
    try {
      setData(await api.addStore(v));
      setInput("");
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setAdding(null);
    }
  };

  const findAll = async (storeId?: string) => {
    setFinding(true);
    setNotice(null);
    try {
      const r = await api.refreshStores(storeId);
      setData(r.data);
      const names = (ids: { id: string; reason: string }[]) =>
        ids.map(
          (s) =>
            `${r.data.stores.find((x) => x.id === s.id)?.name ?? "A store"} ${SKIP_COPY[s.reason] ?? "was skipped"}`,
        );
      if (!r.started.length && r.skipped.length)
        setNotice(`${names(r.skipped).join(". ")}.`);
      else if (r.skipped.length && !storeId)
        setNotice(
          `${names(r.skipped.filter((s) => s.reason !== "paused")).join(". ")}.`.replace(
            /^\.$/,
            "",
          ) || null,
        );
    } catch (e) {
      setNotice((e as Error).message);
    } finally {
      setFinding(false);
    }
  };

  const onData = useCallback((d: StoresData) => setData(d), []);

  return (
    <>
      <section aria-labelledby="stores-title" className="mt-16 md:mt-20">
        <div className="flex flex-wrap items-end justify-between gap-x-6 gap-y-3">
          <div className="max-w-2xl">
            <h2 id="stores-title" className="display m-0 text-title text-ink">
              Your stores
            </h2>
            <p className="mt-3 text-body text-ink-2">
              Atelier searches the sites you add for pieces in your colours and
              sizes that go with what you own, at a price your budget allows.
            </p>
          </div>
          {clothing.length > 0 && (
            <Button
              size="sm"
              variant="secondary"
              icon={<RefreshIcon size={18} />}
              loading={finding}
              disabled={!ready || refreshing}
              onClick={() => findAll()}
            >
              Find picks now
            </Button>
          )}
        </div>

        <IntentBox
          key={data.intent?.text ?? ""} // a saved or cleared request resets the box
          intent={data.intent}
          onChanged={async () => {
            const next = await api.getStores();
            setData(next);
            if (next.stores.some((s) => !s.paused)) void findAll();
          }}
        />

        {/* The quiet control row: who you shop for, and adding a store. */}
        <div className="mt-6 grid gap-x-12 gap-y-5 border-y border-line py-4 lg:grid-cols-[auto_minmax(0,1fr)] lg:items-start">
          <DepartmentPicker
            department={data.department}
            onChanged={async () => {
              const next = await api.getStores();
              setData(next);
              if (!next.aiMissing && next.stores.some((s) => !s.paused))
                void findAll();
            }}
          />
          <div className="min-w-0">
            <p className="hud m-0">
              Add a store{" "}
              <span className="mono normal-case tracking-normal text-ink-3">
                {clothing.length} of {data.maxStores}
              </span>
            </p>
            <form
              className="mt-2 flex max-w-xl gap-2"
              onSubmit={(e) => {
                e.preventDefault();
                void add(input);
              }}
            >
              <label className="min-w-0 flex-1">
                <span className="sr-only">Store name or web address</span>
                <input
                  value={input}
                  onChange={(e) => setInput(e.target.value)}
                  placeholder="Simons or simons.ca"
                  autoComplete="off"
                  autoCapitalize="none"
                  spellCheck={false}
                  enterKeyHint="go"
                  aria-invalid={error ? true : undefined}
                  aria-describedby={error ? "store-error" : undefined}
                  className={inputClass()}
                />
              </label>
              <Button
                type="submit"
                size="md"
                loading={adding != null && adding === input.trim()}
                icon={<PlusIcon size={18} />}
                className="shrink-0"
              >
                Add store
              </Button>
            </form>
            {error && (
              <p
                id="store-error"
                role="alert"
                className="mt-2 text-[13px] text-danger"
              >
                {error}
              </p>
            )}
            {data.suggestions.length > 0 && (
              <div className="mt-3">
                <p className="mono m-0 text-[11px] text-ink-3">
                  Suggestions. Nothing is added until you pick one.
                </p>
                <div
                  role="group"
                  aria-label="Suggested stores"
                  className="no-scrollbar -mx-4 mt-1 flex gap-2 overflow-x-auto px-4 py-2 md:mx-0 md:flex-wrap md:px-0"
                >
                  {data.suggestions.map((s) => (
                    <Chip
                      key={s.domain}
                      size="sm"
                      disabled={adding != null}
                      onClick={() => add(s.name)}
                      aria-label={`Add ${s.name} (${s.domain})`}
                    >
                      {adding === s.name ? `Adding ${s.name}` : s.name}
                    </Chip>
                  ))}
                </div>
              </div>
            )}
          </div>
        </div>

        {data.aiMissing && (
          <div role="status" className="mt-6 flex max-w-3xl gap-3">
            <span
              aria-hidden
              className="block w-[2px] shrink-0 self-stretch bg-warn"
            />
            <p className="m-0 text-small text-ink-2">
              <span className="block font-medium text-ink">
                Store picks need a Gemini or Anthropic key
              </span>
              Add a Gemini or Anthropic key in Me → AI. Either one works. You
              can add stores now; they are searched once a key is set.
            </p>
          </div>
        )}
        {notice && (
          <p aria-live="polite" className="mt-3 text-[13px] text-ink-2">
            {notice}
          </p>
        )}

        {clothing.length === 0 ? (
          <p className="mt-8 max-w-xl text-small text-ink-3">
            No stores yet. Add one above and Atelier starts looking when you tap
            Find picks now, then twice a day.
          </p>
        ) : (
          <div className="mt-12 grid grid-cols-1 gap-16">
            {clothing.map((s) => (
              <StoreRail
                key={s.id}
                store={s}
                now={data.now}
                ready={ready}
                onData={onData}
                onFind={() => findAll(s.id)}
                finding={finding}
              />
            ))}
          </div>
        )}
      </section>
      <ExtrasBlock
        data={data}
        ready={ready}
        finding={finding}
        onData={onData}
        onFind={findAll}
      />
    </>
  );
}

function StoreRail({
  store,
  now,
  ready,
  onData,
  onFind,
  finding,
}: {
  store: StoreDTO;
  now: number;
  ready: boolean;
  onData: (d: StoresData) => void;
  onFind: () => void;
  finding: boolean;
}) {
  const router = useRouter();
  const [busy, setBusy] = useState<Record<string, "wishlist" | "dismiss">>({});
  const [confirmRemove, setConfirmRemove] = useState(false);
  const [msg, setMsg] = useState<string | null>(null);
  const [undo, setUndo] = useState<{ id: string; name: string } | null>(null);
  const [storeBusy, setStoreBusy] = useState(false);
  const [openId, setOpenId] = useState<string | null>(null);

  useEffect(() => {
    if (!confirmRemove) return;
    const t = setTimeout(() => setConfirmRemove(false), 4000);
    return () => clearTimeout(t);
  }, [confirmRemove]);

  const act = async (
    pickId: string,
    action: "wishlist" | "dismiss",
    name: string,
  ) => {
    setBusy((b) => ({ ...b, [pickId]: action }));
    setMsg(null);
    try {
      const r = await api.pickAction(pickId, action);
      onData(r.data);
      setOpenId(null);
      if (action === "dismiss") setUndo({ id: pickId, name });
      else {
        setMsg(
          `${name} is on your wishlist. Its price is checked twice a day.`,
        );
        router.refresh(); // the wishlist rail below picks it up
      }
    } catch (e) {
      setMsg((e as Error).message);
    } finally {
      setBusy((b) => {
        const { [pickId]: _drop, ...rest } = b;
        void _drop;
        return rest;
      });
    }
  };

  const storeAct = async (fn: () => Promise<StoresData>) => {
    setStoreBusy(true);
    try {
      onData(await fn());
    } catch (e) {
      setMsg((e as Error).message);
    } finally {
      setStoreBusy(false);
    }
  };

  const running = store.status === "refreshing";
  const checked = store.lastRefreshedAt
    ? `Checked ${ago(store.lastRefreshedAt, now)}`
    : "Not checked yet";
  const statusLine = running
    ? `Looking through ${store.name}`
    : store.paused
      ? `Paused. Atelier won't search ${store.name} until you resume it.`
      : `${checked}. Prices count against your ${store.currency} budget.`;

  const feedback =
    undo || msg ? (
      <>
        {undo && (
          <p
            aria-live="polite"
            className="m-0 flex flex-wrap items-center gap-2 text-[13px] text-ink-2"
          >
            Hid {undo.name}. Atelier will show fewer like it.
            <button
              type="button"
              className="inline-flex min-h-11 items-center text-ink underline decoration-line-strong underline-offset-4 hover:decoration-ink"
              onClick={async () => {
                const id = undo.id;
                setUndo(null);
                try {
                  onData((await api.pickAction(id, "restore")).data);
                } catch (e) {
                  setMsg((e as Error).message);
                }
              }}
            >
              Undo
            </button>
          </p>
        )}
        {msg && (
          <p aria-live="polite" className="m-0 text-[13px] text-ink-2">
            {msg}
          </p>
        )}
      </>
    ) : null;

  return (
    <div aria-busy={running || undefined}>
      <header className="flex flex-wrap items-center gap-x-4 gap-y-1 border-b border-line pb-2">
        <h3 className="display m-0 text-heading text-ink">{store.name}</h3>
        <span className="mono text-[12px] text-ink-3">
          {store.picks.length} {store.picks.length === 1 ? "pick" : "picks"}
        </span>
        {!running && store.status === "blocked" && (
          <span className="mono rounded-pin border border-warn px-1.5 py-0.5 text-[11px] text-warn">
            Blocked
          </span>
        )}
        {store.paused && (
          <span className="mono rounded-pin border border-control px-1.5 py-0.5 text-[11px] text-ink-2">
            Paused
          </span>
        )}
        <span className="flex-1" />
        <span className="-mr-2 flex items-center">
          {!running && !store.paused && ready && (
            <Button
              size="sm"
              variant="ghost"
              className="px-3"
              disabled={finding}
              onClick={onFind}
              aria-label={`Search ${store.name} now`}
            >
              Search now
            </Button>
          )}
          <Button
            size="sm"
            variant="ghost"
            className="px-3"
            disabled={storeBusy || running}
            onClick={() =>
              storeAct(() => api.pauseStore(store.id, !store.paused))
            }
            aria-label={
              store.paused ? `Resume ${store.name}` : `Pause ${store.name}`
            }
          >
            {store.paused ? "Resume" : "Pause"}
          </Button>
          {confirmRemove ? (
            <Button
              size="sm"
              variant="danger"
              className="px-3"
              disabled={storeBusy}
              onClick={() => storeAct(() => api.removeStore(store.id))}
            >
              Remove {store.name}
            </Button>
          ) : (
            <button
              type="button"
              aria-label={`Remove ${store.name}`}
              onClick={() => setConfirmRemove(true)}
              className="grid size-11 place-items-center rounded-control text-ink-3 transition-[background-color,color,transform] duration-[var(--dur-quick)] hover:bg-surface-2 hover:text-ink active:scale-95"
            >
              <TrashIcon size={18} />
            </button>
          )}
        </span>
      </header>

      <p
        className="mt-2 flex items-center gap-2 text-[13px] text-ink-3"
        aria-live="polite"
      >
        {running && (
          <Spinner size={14} label={`Looking through ${store.name}`} />
        )}
        {statusLine}
      </p>
      {!running && store.status === "blocked" && (
        <p className="mt-1 max-w-2xl text-[13px] text-warn">{`${store.name} doesn't let Atelier read its product pages, so prices come from search results and are marked not verified.`}</p>
      )}
      {!running && store.status === "error" && store.lastError && (
        <p className="mt-1 max-w-2xl text-[13px] text-danger">
          The last search failed: {store.lastError}
        </p>
      )}

      {store.picks.length > 0 && (
        <ul className="mt-5 grid grid-cols-2 gap-x-3 gap-y-8 sm:grid-cols-3 md:gap-x-5 lg:grid-cols-5 2xl:grid-cols-6">
          {store.picks.map((p, i) => (
            <li key={p.id} className="min-w-0">
              <PickCard pick={p} n={i + 1} onOpen={() => setOpenId(p.id)} />
            </li>
          ))}
        </ul>
      )}
      {!running && store.picks.length === 0 && !store.paused && (
        <p className="mt-4 max-w-2xl text-small text-ink-2">
          {store.status === "no_results"
            ? `Nothing on ${store.domain} matched your colours, sizes and budget this time. Atelier tries again in about 12 hours.`
            : store.status === "capped"
              ? (store.lastError ??
                `Today's store searches are used up. ${store.name} is searched again on the next check.`)
              : store.status === "no_key" || !ready
                ? `Waiting for an AI key. ${store.name} is searched as soon as one is set.`
                : `No picks yet. Search ${store.name} now, or wait for the twice-daily check.`}
        </p>
      )}
      {running && store.picks.length === 0 && (
        <ul
          aria-hidden
          className="mt-5 grid grid-cols-2 gap-x-3 sm:grid-cols-3 md:gap-x-5 lg:grid-cols-5 2xl:grid-cols-6"
        >
          {[0, 1, 2, 3].map((i) => (
            <li
              key={i}
              className={cn(
                i >= 2 && "hidden sm:block",
                i >= 3 && "sm:hidden lg:block",
              )}
            >
              <span className="studio-stage block aspect-[4/5] rounded-panel opacity-70" />
              <span className="mt-3 block h-3 w-1/3 rounded-pin bg-surface-2" />
              <span className="mt-2 block h-3 w-2/3 rounded-pin bg-surface-2" />
            </li>
          ))}
        </ul>
      )}

      {!openId && feedback && <div className="mt-3">{feedback}</div>}

      <ProductView
        label={`Picks from ${store.name}`}
        openId={openId}
        onSelect={setOpenId}
        onClose={() => setOpenId(null)}
        entries={store.picks.map((p) =>
          pickEntry({
            pick: p,
            storeName: store.name,
            busy: busy[p.id] ?? null,
            onWishlist: () => act(p.id, "wishlist", p.name),
            onDismiss: () => act(p.id, "dismiss", p.name),
            footer: feedback ?? undefined,
          }),
        )}
      />
    </div>
  );
}

const DEPARTMENTS = [
  { value: "men", label: "Men's" },
  { value: "women", label: "Women's" },
  { value: "all", label: "Both" },
] as const;

const INTENT_EXAMPLES = [
  "A few t-shirts",
  "Trousers for work",
  "Something in olive",
  "Sneakers under 4000",
];

/**
 * "What are you looking for?": the owner's own words become the top priority for every store's picks. Saving
 * re-orders the picks already found at once, then a fresh search brings in more of it.
 */
function IntentBox({
  intent,
  onChanged,
}: {
  intent: StoresData["intent"];
  onChanged: () => Promise<void>;
}) {
  const [text, setText] = useState(intent?.text ?? "");
  const [saving, setSaving] = useState<"save" | "clear" | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const dirty = text.trim() !== (intent?.text ?? "");

  const save = async (value: string | null, kind: "save" | "clear") => {
    setSaving(kind);
    setErr(null);
    try {
      await api.setIntent(value);
      await onChanged();
    } catch (e) {
      setErr(e instanceof Error ? e.message : "Couldn't save that. Try again.");
    } finally {
      setSaving(null);
    }
  };

  return (
    <div className="mt-6 max-w-3xl">
      <label htmlFor="shop-intent" className="hud m-0 block">
        What are you looking for?
      </label>
      <form
        className="mt-2 flex flex-wrap gap-2 sm:flex-nowrap"
        onSubmit={(e) => {
          e.preventDefault();
          const v = text.trim();
          if (!v)
            return intent
              ? void save(null, "clear")
              : setErr("Say what you'd like, for example a few t-shirts.");
          if (dirty) void save(v, "save");
        }}
      >
        <input
          id="shop-intent"
          value={text}
          onChange={(e) => setText(e.target.value)}
          maxLength={200}
          placeholder="A few t-shirts, maybe navy or olive, under 1500"
          autoComplete="off"
          enterKeyHint="search"
          aria-describedby="shop-intent-hint"
          aria-invalid={err ? true : undefined}
          className={cn(
            inputClass(),
            "min-w-0 flex-1 basis-full sm:basis-auto",
          )}
        />
        <Button
          type="submit"
          size="md"
          loading={saving === "save"}
          disabled={saving != null || (!dirty && !!intent)}
          className="shrink-0"
        >
          Find this
        </Button>
        {intent && (
          <Button
            type="button"
            size="md"
            variant="ghost"
            loading={saving === "clear"}
            disabled={saving != null}
            onClick={() => save(null, "clear")}
            className="shrink-0"
          >
            Clear
          </Button>
        )}
      </form>
      <p id="shop-intent-hint" className="mt-2 text-[13px] text-ink-3">
        {intent
          ? intent.summary
            ? `Putting first: ${intent.summary}. The rest of each store's picks still fit your wardrobe.`
            : "Putting this first in every store's search. The rest of each store's picks still fit your wardrobe."
          : "Say it in your own words. Picks put it first, then fill in with what suits your wardrobe."}
      </p>
      {!intent && !text && (
        <div
          role="group"
          aria-label="Examples"
          className="no-scrollbar -mx-4 mt-1 flex gap-2 overflow-x-auto px-4 py-2 md:mx-0 md:flex-wrap md:px-0"
        >
          {INTENT_EXAMPLES.map((ex) => (
            <Chip key={ex} size="sm" onClick={() => setText(ex)}>
              {ex}
            </Chip>
          ))}
        </div>
      )}
      {err && (
        <p role="alert" className="mt-2 text-[13px] text-danger">
          {err}
        </p>
      )}
    </div>
  );
}

/** Which department store picks search. Until the owner chooses, it follows the body frame (neutral = both). */
function DepartmentPicker({
  department,
  onChanged,
}: {
  department: StoresData["department"];
  onChanged: () => Promise<void>;
}) {
  const [saving, setSaving] = useState<string | null>(null);
  const [err, setErr] = useState<string | null>(null);
  return (
    <div className="min-w-0">
      <p id="dept-label" className="hud m-0">
        Shopping for
      </p>
      <div
        role="radiogroup"
        aria-labelledby="dept-label"
        aria-describedby={department.chosen ? undefined : "dept-hint"}
        className="mt-2 flex flex-wrap items-center gap-2 lg:min-h-12"
      >
        {DEPARTMENTS.map((d) => (
          <Chip
            key={d.value}
            role="radio"
            aria-pressed={undefined}
            aria-checked={department.chosen && department.value === d.value}
            selected={department.chosen && department.value === d.value}
            disabled={saving != null}
            onClick={async () => {
              if (department.chosen && department.value === d.value) return;
              setSaving(d.value);
              setErr(null);
              try {
                await api.setDepartment(d.value);
                await onChanged();
              } catch (e) {
                setErr(
                  e instanceof Error
                    ? e.message
                    : "Couldn't save that. Try again.",
                );
              } finally {
                setSaving(null);
              }
            }}
          >
            {saving === d.value ? `Saving ${d.label}` : d.label}
          </Chip>
        ))}
      </div>
      {!department.chosen && (
        <p id="dept-hint" className="mt-2 text-[13px] text-ink-3">
          Pick one so the picks match what you wear.
        </p>
      )}
      {err && (
        <p role="alert" className="mt-2 text-[13px] text-danger">
          {err}
        </p>
      )}
    </div>
  );
}

const EXTRA_COPY = {
  fragrance: {
    title: "Fragrance",
    placeholder: "Perfume shop name or web address",
    empty: "No fragrance sites. Add one above.",
  },
  caps: {
    title: "Caps",
    placeholder: "Cap shop name or web address",
    empty: "No cap sites. Add one above.",
  },
} as const;

/**
 * Shop extras: fragrance and caps. Atelier starts you with a few shops for each (you can remove them or add your
 * own); picks are men's or women's per your department and always under the price limit shown.
 */
function ExtrasBlock({
  data,
  ready,
  finding,
  onData,
  onFind,
}: {
  data: StoresData;
  ready: boolean;
  finding: boolean;
  onData: (d: StoresData) => void;
  onFind: (storeId?: string) => Promise<void>;
}) {
  const cur = data.extras.currency;
  return (
    <section aria-labelledby="extras-title" className="mt-24">
      <div className="max-w-2xl">
        <h2 id="extras-title" className="display m-0 text-title text-ink">
          Fragrance & caps
        </h2>
        <p className="mt-3 text-body text-ink-2">
          Picks from shops Atelier chose for these, kept under your budget: up
          to {formatMoney(data.extras.caps.fragrance, cur)} for fragrance ({formatMoney(data.extras.caps.designer, cur)} for designer bottles) and{" "}
          {formatMoney(data.extras.caps.caps, cur)} for caps. Change these in Me → Settings → Fragrance & caps.
        </p>
      </div>
      {(["fragrance", "caps"] as const).map((kind) => (
        <ExtraKindRail
          key={kind}
          kind={kind}
          data={data}
          ready={ready}
          finding={finding}
          onData={onData}
          onFind={onFind}
        />
      ))}
    </section>
  );
}

function ExtraKindRail({
  kind,
  data,
  ready,
  finding,
  onData,
  onFind,
}: {
  kind: "fragrance" | "caps";
  data: StoresData;
  ready: boolean;
  finding: boolean;
  onData: (d: StoresData) => void;
  onFind: (storeId?: string) => Promise<void>;
}) {
  const copy = EXTRA_COPY[kind];
  const stores = data.stores.filter((s) => s.kind === kind);
  const [input, setInput] = useState("");
  const [adding, setAdding] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const id = `extra-${kind}`;
  const add = async () => {
    const v = input.trim();
    if (!v) return setError("Type a shop name or its web address.");
    setAdding(true);
    setError(null);
    try {
      onData(await api.addStore(v, kind));
      setInput("");
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setAdding(false);
    }
  };
  return (
    <div role="group" aria-labelledby={`${id}-title`} className="mt-12">
      <div className="flex flex-wrap items-end justify-between gap-x-6 gap-y-3 border-b border-line pb-4">
        <h3 id={`${id}-title`} className="m-0 text-[22px] font-medium text-ink">
          {copy.title}{" "}
          <span className="mono text-[12px] text-ink-3">
            {stores.length} of {data.extras.maxStores} shops
          </span>
        </h3>
        <form
          className="flex w-full max-w-md gap-2"
          onSubmit={(e) => {
            e.preventDefault();
            void add();
          }}
        >
          <label className="min-w-0 flex-1">
            <span className="sr-only">{copy.placeholder}</span>
            <input
              value={input}
              onChange={(e) => setInput(e.target.value)}
              placeholder={copy.placeholder}
              autoComplete="off"
              autoCapitalize="none"
              spellCheck={false}
              enterKeyHint="go"
              aria-invalid={error ? true : undefined}
              aria-describedby={error ? `${id}-error` : undefined}
              className={inputClass()}
            />
          </label>
          <Button
            type="submit"
            size="md"
            variant="secondary"
            loading={adding}
            icon={<PlusIcon size={18} />}
            className="shrink-0"
          >
            Add
          </Button>
        </form>
      </div>
      {error && (
        <p
          id={`${id}-error`}
          role="alert"
          className="mt-2 text-[13px] text-danger"
        >
          {error}
        </p>
      )}
      {kind === "fragrance" && (
        <FragranceCollection
          initial={data.fragrances}
          onChanged={() => void api.getStores().then(onData).catch(() => {})}
          updating={finding}
          onUpdatePicks={() => {
            for (const s of stores) void onFind(s.id);
          }}
        />
      )}
      {stores.length === 0 ? (
        <p className="mt-6 text-small text-ink-3">{copy.empty}</p>
      ) : (
        <div className="mt-10 grid grid-cols-1 gap-16">
          {stores.map((s) => (
            <StoreRail
              key={s.id}
              store={s}
              now={data.now}
              ready={ready}
              onData={onData}
              onFind={() => void onFind(s.id)}
              finding={finding}
            />
          ))}
        </div>
      )}
    </div>
  );
}
