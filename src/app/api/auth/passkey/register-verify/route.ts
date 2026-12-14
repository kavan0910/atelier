import { NextResponse } from "next/server";
import type { RegistrationResponseJSON } from "@simplewebauthn/server";
import { getSessionUser } from "@/lib/auth/sessions";
import { jsonError, readJson } from "@/lib/auth/http";
import { verifyRegistration } from "@/lib/auth/webauthn";

export async function POST(req: Request) {
  const parsed = await readJson(req);
  if ("response" in parsed) return parsed.response;
  const user = await getSessionUser();
  if (!user) return jsonError(401, "Sign in first.");
  try {
    const ok = await verifyRegistration(user.id, parsed.body as RegistrationResponseJSON);
    if (!ok) return jsonError(400, "Passkey could not be verified. Try again.");
    return NextResponse.json({ ok: true });
  } catch (e) {
    return jsonError(400, e instanceof Error ? e.message : "Passkey could not be verified.");
  }
}
