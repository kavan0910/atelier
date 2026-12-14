"use client";
import type { ReactNode } from "react";
import type { LookItemDTO } from "@/lib/stylist/dto";
import type { FocusRect } from "@/components/studio";
import { CropCorners } from "@/components/studio";
import { cn } from "@/components/ui/cn";

/**
 * Where each garment of a look sits on the body. One slot per garment, from its category group (and, for
 * accessories and jewellery, its category text). The slot places the pin on a rendered portrait, the garment in the
 * flat lay, and the camera's push-in rect.
 */
export type Slot = "head" | "neck" | "outer" | "top" | "full" | "waist" | "bottom" | "feet" | "hand" | "bag";

export function slotOf(item: Pick<LookItemDTO, "categoryGroup" | "category">): Slot {
  const c = item.category.toLowerCase();
  switch (item.categoryGroup) {
    case "top":
    case "activewear":
    case "ethnic_top":
      return "top";
    case "outerwear":
    case "drape":
      return "outer";
    case "one_piece":
    case "ethnic_set":
      return "full";
    case "bottom":
    case "ethnic_bottom":
      return "bottom";
    case "footwear":
      return "feet";
    case "watch":
      return "hand";
    case "bag":
      return "bag";
    case "jewellery":
      return /ring|bracelet|bangle|cuff/.test(c) ? "hand" : /earring|stud|hoop|tikka|nose/.test(c) ? "head" : "neck";
    case "accessory":
      if (/belt/.test(c)) return "waist";
      if (/sunglass|glasses|hat|cap|beanie|hair/.test(c)) return "head";
      if (/scarf|tie|muffler|stole|dupatta/.test(c)) return "neck";
      if (/bag|tote|clutch/.test(c)) return "bag";
      return "hand";
  }
  return "top";
}

/** Pin spots on a rendered portrait (3:4, full length, the person centred), in % of the frame. */
const PORTRAIT_PIN: Record<Slot, [number, number]> = {
  head: [50, 13],
  neck: [50, 23],
  outer: [37, 36],
  top: [50, 31],
  full: [50, 40],
  waist: [50, 47],
  bottom: [50, 66],
  feet: [45, 92],
  hand: [34, 49],
  bag: [67, 51],
};
/** Push-in rects on a rendered portrait (fractions of the frame). */
const PORTRAIT_FOCUS: Record<Slot, FocusRect> = {
  head: { x: 0.3, y: 0.03, w: 0.4, h: 0.2 },
  neck: { x: 0.3, y: 0.12, w: 0.4, h: 0.2 },
  outer: { x: 0.2, y: 0.16, w: 0.6, h: 0.4 },
  top: { x: 0.22, y: 0.17, w: 0.56, h: 0.34 },
  full: { x: 0.2, y: 0.15, w: 0.6, h: 0.6 },
  waist: { x: 0.3, y: 0.38, w: 0.4, h: 0.18 },
  bottom: { x: 0.26, y: 0.45, w: 0.48, h: 0.42 },
  feet: { x: 0.28, y: 0.8, w: 0.44, h: 0.2 },
  hand: { x: 0.2, y: 0.4, w: 0.3, h: 0.2 },
  bag: { x: 0.5, y: 0.4, w: 0.3, h: 0.25 },
};

/** Flat-lay boxes (x, y, w, h in % of the 3:4 frame), laid out like a body standing on the floor. */
const LAY: Record<Slot, [number, number, number, number]> = {
  outer: [6, 6, 54, 44],
  top: [22, 6, 56, 40],
  full: [18, 5, 64, 64],
  bottom: [27, 42, 46, 42],
  feet: [30, 82, 40, 15],
  head: [70, 3, 24, 13],
  neck: [4, 3, 22, 15],
  waist: [64, 44, 30, 12],
  hand: [4, 48, 22, 15],
  bag: [70, 58, 27, 24],
};

export type Placed = { item: LookItemDTO; n: number; slot: Slot; pin: [number, number]; focus: FocusRect; box: [number, number, number, number] };

/**
 * Number the look's garments (outer layer to feet, then accessories) and place each one. `mode` picks the pin and
 * camera spots: "portrait" for a rendered photo of the person, "lay" for the flat lay.
 */
export function placeLook(items: LookItemDTO[], mode: "portrait" | "lay"): Placed[] {
  const order: Slot[] = ["outer", "top", "full", "bottom", "feet", "waist", "neck", "head", "hand", "bag"];
  const sorted = items
    .map((item, i) => ({ item, i, slot: slotOf(item) }))
    .sort((a, b) => order.indexOf(a.slot) - order.indexOf(b.slot) || a.i - b.i);
  const hasOuter = sorted.some((s) => s.slot === "outer");
  const seen: Partial<Record<Slot, number>> = {};
  return sorted.map(({ item, slot }, k) => {
    const dup = (seen[slot] = (seen[slot] ?? -1) + 1);
    let box = LAY[slot];
    // A top under an outer layer moves right so both read.
    if (slot === "top" && hasOuter) box = [40, 9, 52, 38];
    if (dup) box = [Math.min(box[0] + dup * 10, 100 - box[2]), box[1] + dup * 4, box[2] * 0.9, box[3] * 0.9];
    const [bx, by, bw, bh] = box;
    let pin: [number, number];
    let focus: FocusRect;
    if (mode === "portrait") {
      const p = PORTRAIT_PIN[slot];
      pin = [p[0] + dup * 12, p[1] + (slot === "top" && hasOuter ? -4 : 0) + dup * 3];
      focus = PORTRAIT_FOCUS[slot];
    } else {
      pin = [bx + bw / 2, by + bh / 2];
      // The camera frames the middle of the garment, so a push-in reads as a close-up of the piece.
      const k = 0.72;
      focus = { x: (bx + (bw * (1 - k)) / 2) / 100, y: (by + (bh * (1 - k)) / 2) / 100, w: (bw * k) / 100, h: (bh * k) / 100 };
    }
    return { item, n: k + 1, slot, pin, focus, box };
  });
}

/**
 * The look as a flat lay on the studio floor: each cutout in its place on the body, a soft contact shadow under
 * the shoes. Without a cutout, the garment's own colours stand in as a swatch. Item names are figcaptions (read by
 * screen readers and the E2E suite), not shown.
 */
export function FlatLay({ placed, className }: { placed: Placed[]; className?: string }) {
  return (
    <div className={cn("absolute inset-0 isolate", className)} data-look-view="lay">
      <span aria-hidden className="contact-shadow absolute bottom-[1%] left-1/2 h-[5%] w-[56%] -translate-x-1/2" />
      {placed.map(({ item, box: [x, y, w, h] }, i) => {
        const a = item.colors[0]?.hex ?? "var(--surface-2)";
        const b = item.colors[1]?.hex;
        return (
          <figure key={item.id + i} className="absolute m-0" style={{ left: `${x}%`, top: `${y}%`, width: `${w}%`, height: `${h}%`, zIndex: i + 1 }}>
            {item.imageUrl ? (
              // eslint-disable-next-line @next/next/no-img-element -- user cutouts come from /api/files with auth
              <img
                src={item.imageUrl}
                alt=""
                decoding="async"
                draggable={false}
                className="size-full object-contain drop-shadow-[0_6px_10px_rgb(0_0_0/0.10)]"
              />
            ) : (
              <span
                aria-hidden
                className="absolute inset-[12%] rounded-[4px] shadow-[inset_0_0_0_1px_var(--line-strong)]"
                style={{ background: b ? `linear-gradient(135deg, ${a} 50%, ${b} 50%)` : a }}
              />
            )}
            <figcaption className="sr-only">{item.name}</figcaption>
          </figure>
        );
      })}
    </div>
  );
}

/**
 * A rendered portrait presented as a framed photograph. The renders carry their own light studio backdrop
 * (~#F3F4F6, the light canvas; see PORTRAIT_PROMPT_VERSION 4), so the pane is light with dark crop corners
 * (`data-theme="light"`) in both themes, matching the portrait stage: the render meets it without a seam.
 */
export function PhotoFrame({ children, className }: { children: ReactNode; className?: string }) {
  return (
    // The shadow follows the page theme; the pane inside is always the light studio.
    <div className={cn("absolute inset-0 rounded-[4px] shadow-2", className)}>
      <div data-theme="light" className="absolute inset-0 overflow-hidden rounded-[inherit] bg-canvas">
        {children}
        <CropCorners inset={10} size={12} />
      </div>
    </div>
  );
}
