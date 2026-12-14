import type { Color } from "@/lib/db/schema";

/** Contracts for the Wardrobe's 3D clothing rail. */
export type RailItem = { id: string; name: string; imageUrl: string | null; colors: Color[]; laundry?: string };
export type ClothingRailProps = { items: RailItem[]; onSelect?: (id: string) => void; className?: string };
