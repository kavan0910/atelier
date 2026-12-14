/** Event ids contain ":" and "@" — clients encodeURIComponent them; decode defensively (Next may already have). */
export function decodeEventId(raw: string): string {
  if (!raw.includes("%")) return raw;
  try {
    return decodeURIComponent(raw);
  } catch {
    return raw;
  }
}
