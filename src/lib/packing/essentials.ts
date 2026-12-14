/** Pure checklist helpers shared by the server and the Plan client. */
import type { trips } from "../db/schema";

type TripPlan = NonNullable<(typeof trips.$inferSelect)["plan"]>;

/** Non-wardrobe checklist entries derived from the plan (pure). */
export function essentialsFor(plan: TripPlan | null): { key: string; label: string }[] {
  const out = [
    { key: "extra:sleepwear", label: "Sleepwear" },
    { key: "extra:underwear", label: "Underwear & socks" },
    { key: "extra:toiletries", label: "Toiletries" },
    { key: "extra:chargers", label: "Phone & chargers" },
  ];
  if (plan?.days.some((d) => d.note?.startsWith("☂"))) out.push({ key: "extra:umbrella", label: "Umbrella" });
  if (plan?.days.some((d) => d.note?.startsWith("❄"))) out.push({ key: "extra:gloves", label: "Gloves & scarf" });
  if (plan?.days.some((d) => d.occasion === "gym")) out.push({ key: "extra:gymkit", label: "Gym socks & bottle" });
  return out;
}
