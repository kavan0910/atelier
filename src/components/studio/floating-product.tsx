import type { ReactNode } from "react";
import { cn } from "@/components/ui/cn";

/**
 * FloatingProduct: a garment cutout hovering over the studio floor with a soft contact shadow under it, the way a
 * product sits on the item page. The image should be a cutout (transparent background) shown with object-contain.
 *
 *   <FloatingProduct src={item.cutout} alt="Navy blazer" className="w-[min(80vw,420px)]" />
 *   <FloatingProduct float>{<Image … />}</FloatingProduct>
 *
 * - `float`: a slow idle bob (off by default; never under reduced motion). Use it on one product at most.
 * - `lift`: gap between the product and its shadow, in % of the width (default 6).
 * - `ratio`: box aspect ratio (default "1/1").
 * Never tint the photo: garments are the colour on screen.
 */
export function FloatingProduct({
  src,
  alt = "",
  children,
  float,
  lift = 6,
  ratio = "1/1",
  className,
  imgClassName,
}: {
  src?: string;
  alt?: string;
  children?: ReactNode;
  float?: boolean;
  lift?: number;
  ratio?: string;
  className?: string;
  imgClassName?: string;
}) {
  return (
    <figure className={cn("relative m-0", className)}>
      <div className={cn("relative z-[1]", float && "studio-float motion-reduce:animate-none")} style={{ aspectRatio: ratio, paddingBottom: `${lift}%` }}>
        {children ??
          (src ? (
            // eslint-disable-next-line @next/next/no-img-element
            <img src={src} alt={alt} decoding="async" draggable={false} className={cn("size-full object-contain", imgClassName)} />
          ) : null)}
      </div>
      <span aria-hidden className="contact-shadow absolute bottom-0 left-1/2 h-[7%] w-[62%] -translate-x-1/2" />
    </figure>
  );
}
