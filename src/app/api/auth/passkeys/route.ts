import { NextResponse } from "next/server";
import { getSessionUser } from "@/lib/auth/sessions";
import { jsonError } from "@/lib/auth/http";
import { listPasskeys } from "@/lib/auth/webauthn";

export async function GET() {
  const user = await getSessionUser();
  if (!user) return jsonError(401, "Sign in first.");
  return NextResponse.json({ passkeys: listPasskeys(user.id) });
}
