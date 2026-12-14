"use client";
import { useState } from "react";
import { Sheet } from "@/components/ui/sheet";
import { Chip } from "@/components/ui/chip";
import { Button } from "@/components/ui/button";

const REASONS = [
  "Too formal",
  "Too casual",
  "Colours don't work",
  "Wrong for the weather",
  "Don't like a piece",
  "Wore it recently",
  "Not my style",
] as const;

/** Optional reason for a thumbs-down. Sending with nothing selected still records the thumbs-down. */
export function ReasonSheet({
  open,
  onClose,
  onSubmit,
}: {
  open: boolean;
  onClose: () => void;
  onSubmit: (reason: string | undefined) => void;
}) {
  const [picked, setPicked] = useState<string[]>([]);
  const [note, setNote] = useState("");

  const submit = () => {
    const reason = [...picked, note.trim()].filter(Boolean).join("; ");
    onSubmit(reason || undefined);
    setPicked([]);
    setNote("");
  };

  return (
    <Sheet open={open} onClose={onClose} title="Why not this look?" description="Optional. The stylist uses your reason for the next looks.">
      <div className="flex flex-wrap gap-2 pt-1" role="group" aria-label="Reasons">
        {REASONS.map((r) => (
          <Chip key={r} selected={picked.includes(r)} onClick={() => setPicked((p) => (p.includes(r) ? p.filter((x) => x !== r) : [...p, r]))}>
            {r}
          </Chip>
        ))}
      </div>
      <label className="mt-6 block">
        <span className="plaque-text">Anything else</span>
        <textarea
          value={note}
          onChange={(e) => setNote(e.target.value)}
          maxLength={300}
          rows={3}
          placeholder="e.g. the shoes feel too heavy with linen"
          className="mt-2 w-full resize-none rounded-[10px] border border-seam-strong bg-wall-2 p-3 text-body text-ivory outline-none placeholder:text-ivory-3 focus-visible:border-brass"
        />
      </label>
      <Button variant="primary" block className="mt-5" onClick={submit}>
        Send feedback
      </Button>
    </Sheet>
  );
}
