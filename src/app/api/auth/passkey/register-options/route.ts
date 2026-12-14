import { NextResponse } from "next/server";
import { getSessionUser } from "@/lib/auth/sessions";
import { jsonError } from "@/lib/auth/http";
import { sameOrigin } from "@/lib/auth/request";
import { registrationOptions } from "@/lib/auth/webauthn";

/** Adding a passkey requires an existing (password or passkey) session. */
export async function POST() {
  if (!(await sameOrigin())) return jsonError(403, "Cross-origin request refused");
  const user = await getSessionUser();
  if (!user) return jsonError(401, "Sign in first.");
  return NextResponse.json(await registrationOptions(user));
}
