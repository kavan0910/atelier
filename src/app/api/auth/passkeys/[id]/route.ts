import { NextResponse } from "next/server";
import { and, eq } from "drizzle-orm";
import { db, schema } from "@/lib/db/client";
import { getSessionUser } from "@/lib/auth/sessions";
import { findUserById } from "@/lib/auth/users";
import { jsonError } from "@/lib/auth/http";
import { sameOrigin } from "@/lib/auth/request";
import { listPasskeys } from "@/lib/auth/webauthn";

export async function DELETE(_req: Request, ctx: { params: Promise<{ id: string }> }) {
  if (!(await sameOrigin())) return jsonError(403, "Cross-origin request refused");
  const user = await getSessionUser();
  if (!user) return jsonError(401, "Sign in first.");
  const { id } = await ctx.params;
  const remaining = listPasskeys(user.id).filter((p) => p.id !== id);
  if (remaining.length === 0 && !findUserById(user.id)?.passwordHash) {
    return jsonError(400, "This is your only way to sign in. Add a password or another passkey first.");
  }
  db.delete(schema.passkeys).where(and(eq(schema.passkeys.id, id), eq(schema.passkeys.userId, user.id))).run();
  return NextResponse.json({ ok: true, passkeys: remaining });
}
