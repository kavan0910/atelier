/* eslint-disable @next/next/no-img-element -- user files come from an authenticated route; next/image adds nothing here */
import type { ItemLite } from "@/lib/money/dto";
import { imageUrl } from "@/lib/wardrobe/constants";
import { cn } from "@/components/ui";

/**
 * A garment or product photo, whole and untinted (the clothes supply the colour). Cutouts are contained with a
 * little air; full photos fill the frame. Falls back to the garment's colour as a swatch.
 */
export function ProductImage({ item, className, eager }: { item: Pick<ItemLite, "cutoutImage" | "originalImage" | "name" | "category" | "colors">; className?: string; eager?: boolean }) {
  const src = imageUrl(item.cutoutImage) ?? imageUrl(item.originalImage);
  if (!src) {
    return (
      <span aria-hidden className={cn("grid size-full place-items-center bg-surface-2", className)}>
        <span className="size-1/3 rounded-full ring-1 ring-line-strong" style={{ background: item.colors[0]?.hex ?? "var(--surface)" }} />
      </span>
    );
  }
  return (
    <img
      src={src}
      alt={item.name || item.category}
      loading={eager ? "eager" : "lazy"}
      decoding="async"
      draggable={false}
      className={cn("size-full select-none", item.cutoutImage ? "object-contain p-[9%]" : "object-cover", className)}
    />
  );
}

/** A small square thumbnail on the studio surface, for rows and lists. */
export function ProductThumb({ item, className }: { item?: Pick<ItemLite, "cutoutImage" | "originalImage" | "name" | "category" | "colors">; className?: string }) {
  return (
    <span className={cn("block size-14 shrink-0 overflow-hidden rounded-[4px] bg-surface-2", className)}>
      {item && <ProductImage item={item} />}
    </span>
  );
}
