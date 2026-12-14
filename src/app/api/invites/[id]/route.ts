import { NextResponse } from "next/server";
import { getUser } from "@/lib/server/session";
import { isOwner } from "@/lib/auth/users";
import { jsonError } from "@/lib/auth/http";
import { sameOrigin } from "@/lib/auth/request";
import { listInvites, revokeInvite } from "@/lib/auth/invites";

/** Owner only: stop an unused code working. */
export async function DELETE(_req: Request, ctx: { params: Promise<{ id: string }> }) {
  if (!(await sameOrigin())) return jsonError(403, "Cross-origin request refused");
  const user = await getUser();
  if (!user) return jsonError(401, "Sign in first.");
  if (!isOwner(user.id)) return jsonError(403, "Only the owner can invite people.");
  const { id } = await ctx.params;
  if (!revokeInvite(id)) return jsonError(404, "That code is already used, revoked or gone.");
  return NextResponse.json({ ok: true, invites: listInvites() });
}
