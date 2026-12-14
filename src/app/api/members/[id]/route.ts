import { NextResponse } from "next/server";
import { getUser } from "@/lib/server/session";
import { isOwner } from "@/lib/auth/users";
import { jsonError } from "@/lib/auth/http";
import { sameOrigin } from "@/lib/auth/request";
import { listMembers, removeMember } from "@/lib/auth/invites";

/** Owner only: remove someone's account and all their data. The owner's own account can't be removed here. */
export async function DELETE(_req: Request, ctx: { params: Promise<{ id: string }> }) {
  if (!(await sameOrigin())) return jsonError(403, "Cross-origin request refused");
  const user = await getUser();
  if (!user) return jsonError(401, "Sign in first.");
  if (!isOwner(user.id)) return jsonError(403, "Only the owner can remove people.");
  const { id } = await ctx.params;
  if (id === user.id) return jsonError(400, "You can't remove your own account.");
  if (!(await removeMember(id))) return jsonError(404, "That account is already gone.");
  return NextResponse.json({ ok: true, members: listMembers() });
}
