import { NextResponse } from "next/server";
import { z } from "zod";
import { getUser } from "@/lib/server/session";
import { isOwner } from "@/lib/auth/users";
import { jsonError, readJson } from "@/lib/auth/http";
import { createInvite, listInvites, listMembers } from "@/lib/auth/invites";
import { INVITE_MINUTES, formatInviteCode } from "@/lib/auth/invite-code";
import { sweepExpiredTemps } from "@/lib/auth/temp-accounts";

/** Owner only: recent invite codes (never the codes themselves) and who has an account. */
export async function GET() {
  const user = await getUser();
  if (!user) return jsonError(401, "Sign in first.");
  if (!isOwner(user.id)) return jsonError(403, "Only the owner can invite people.");
  await sweepExpiredTemps(Date.now(), true);
  return NextResponse.json({ invites: listInvites(), members: listMembers() });
}

const Body = z.object({ minutes: z.number().int().refine((m) => (INVITE_MINUTES as readonly number[]).includes(m)).optional() });

/** Owner only: a new one-time code. The plain code is in this response and nowhere else. */
export async function POST(req: Request) {
  const parsed = await readJson(req);
  if ("response" in parsed) return parsed.response;
  const user = await getUser();
  if (!user) return jsonError(401, "Sign in first.");
  if (!isOwner(user.id)) return jsonError(403, "Only the owner can invite people.");
  const body = Body.safeParse(parsed.body ?? {});
  if (!body.success) return jsonError(400, `Pick one of ${INVITE_MINUTES.join(", ")} minutes.`);
  const inv = createInvite(user.id, body.data.minutes);
  return NextResponse.json({ id: inv.id, code: formatInviteCode(inv.code), expiresAt: inv.expiresAt, invites: listInvites() });
}
