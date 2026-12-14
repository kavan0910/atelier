import { requireUser } from "@/lib/server/session";
import { getProfile, updateProfile } from "@/lib/auth/profile";
import { parseTodayLocation } from "@/lib/weather/location-pref";
import { jsonError, readJson } from "@/lib/auth/http";

/** GET → { location } (null = not chosen yet). */
export async function GET() {
  const user = await requireUser();
  return Response.json({ location: parseTodayLocation(getProfile(user.id).settings?.todayLocation) }, { headers: { "cache-control": "no-store" } });
}

/** PUT { mode: "place", place } | { mode: "device", last } → { location }. Saved on the account. */
export async function PUT(req: Request) {
  const parsed = await readJson(req); // same-origin requests only
  if ("response" in parsed) return parsed.response;
  const user = await requireUser();
  const location = parseTodayLocation(parsed.body);
  if (!location) return jsonError(400, "Invalid location");
  const current = getProfile(user.id);
  updateProfile(user.id, { settings: { ...current.settings, todayLocation: location } });
  return Response.json({ location });
}
