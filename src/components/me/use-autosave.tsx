"use client";
import { useEffect, useRef, useState } from "react";

export type SaveState = "idle" | "saving" | "saved" | "error";

/** Debounced autosave: calls `save(value)` `delay` ms after the value stops changing. */
export function useAutosave<T>(value: T, save: (v: T) => Promise<unknown>, delay = 600): SaveState {
  const [state, setState] = useState<SaveState>("idle");
  const last = useRef(JSON.stringify(value));
  const saveRef = useRef(save);
  useEffect(() => {
    saveRef.current = save;
  });
  useEffect(() => {
    const snap = JSON.stringify(value);
    if (snap === last.current) return;
    const t = setTimeout(async () => {
      setState("saving");
      try {
        await saveRef.current(value);
        last.current = snap;
        setState("saved");
      } catch {
        setState("error");
      }
    }, delay);
    return () => clearTimeout(t);
  }, [value, delay]);
  return state;
}

export function SaveIndicator({ state }: { state: SaveState }) {
  const text = { idle: "", saving: "Saving", saved: "Saved", error: "Couldn't save. It will retry on your next change." }[state];
  return (
    <span
      aria-live="polite"
      className={`hud inline-flex items-center gap-1.5 transition-opacity duration-150 ${state === "idle" ? "opacity-0" : "opacity-100"} ${state === "error" ? "!text-danger" : ""}`}
    >
      {state === "saved" && <span aria-hidden className="size-1.5 bg-ok" />}
      {text}
    </span>
  );
}
