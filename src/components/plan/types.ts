/** Serializable shapes passed from the Plan server page to its client components. */
import type { CategoryGroup, Color } from "@/lib/db/schema";
import type { LookItemDTO } from "@/lib/stylist/dto";

export type CalendarDTO = { id: string; label: string; url: string; lastSyncedAt: number | null; lastError: string | null; createdAt: number };

export type TripDTO = {
  id: string;
  destination: { name: string; lat: number; lon: number };
  startDate: string;
  endDate: string;
  occasions: string[];
  plan: { itemIds: string[]; days: { date: string; occasion: string; itemIds: string[]; note?: string }[]; notes?: string } | null;
  packed: string[];
  createdAt: number;
};

export type WardrobeLite = { id: string; name: string; categoryGroup: CategoryGroup; category: string; colors: Color[]; pattern: string | null; imageUrl: string | null };

export type HistoryEntry = { id: string; wornOn: string; occasion: string | null; attendees: string[]; eventTitle: string | null; items: LookItemDTO[] };

export const OCCASION_OPTIONS = ["office", "casual", "date", "party", "celebration", "wedding", "formal", "gym", "travel", "lounge"] as const;
export const OCCASION_LABEL: Record<string, string> = {
  office: "Office", casual: "Casual", date: "Date", party: "Party", celebration: "Celebration", wedding: "Wedding",
  gym: "Gym", travel: "Travel", formal: "Formal", lounge: "Lounge",
  festive: "Celebration", // saved before the rename
};
