/* eslint-disable @next/next/no-img-element -- user files come from an authenticated route; next/image adds nothing here */
import { imageUrl } from "@/lib/wardrobe/constants";
import type { Item } from "@/lib/wardrobe/filters";
import { cn } from "@/components/ui";

/**
 * Garment picture on the studio canvas, no box: a cutout floats with a soft hang shadow, a plain photo fills the
 * frame. Never tinted. Prefers the cutout, falls back to the original, then to the garment's first colour.
 */
export function ItemImage({
  item,
  className,
  imgClassName,
  eager,
  width = 640,
}: {
  item: Pick<Item, "cutoutImage" | "originalImage" | "name" | "colors" | "category">;
  className?: string;
  imgClassName?: string;
  eager?: boolean;
  /** Pixel width to fetch (a screen-sized WebP); the full-size original is never needed for display. */
  width?: number;
}) {
  const src = imageUrl(item.cutoutImage, width) ?? imageUrl(item.originalImage, width);
  const isCutout = Boolean(item.cutoutImage);
  return (
    <div className={cn("relative grid place-items-center overflow-hidden", className)}>
      {src ? (
        <img
          src={src}
          alt={item.name || item.category}
          loading={eager ? "eager" : "lazy"}
          decoding="async"
          draggable={false}
          className={cn(
            "h-full w-full select-none",
            isCutout ? "object-contain p-[8%] drop-shadow-hang" : "object-cover",
            imgClassName,
          )}
        />
      ) : (
        <div className="flex h-full w-full items-center justify-center">
          <span className="aspect-square w-1/3 rounded-full ring-1 ring-seam-strong" style={{ background: item.colors[0]?.hex ?? "var(--wall)" }} aria-hidden />
        </div>
      )}
    </div>
  );
}
