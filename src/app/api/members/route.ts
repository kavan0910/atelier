import { NextResponse } from "next/server";
import { z } from "zod";
import { getUser } from "@/lib/server/session";
import { isOwner } from "@/lib/auth/users";
import { jsonError, readJson } from "@/lib/auth/http";
import { listMembers } from "@/lib/auth/invites";
import { TEMP_HOURS, createTempAccount, sweepExpiredTemps } from "@/lib/auth/temp-accounts";

const Body = z.object({
  hours: z.number().int().refine((h) => (TEMP_HOURS as readonly number[]).includes(h)).optional(),
  name: z.string().trim().max(80).optional(),
});

/** Owner only: a temporary login (username + password) that expires by itself. The password is only in this response. */
export async function POST(req: Request) {
  const parsed = await readJson(req);
  if ("response" in parsed) return parsed.response;
  const user = await getUser();
  if (!user) return jsonError(401, "Sign in first.");
  if (!isOwner(user.id)) return jsonError(403, "Only the owner can make logins.");
  const body = Body.safeParse(parsed.body ?? {});
  if (!body.success) return jsonError(400, `Pick ${TEMP_HOURS.join(", ")} hours, and a name under 80 characters.`);
  await sweepExpiredTemps(Date.now(), true);
  const t = await createTempAccount(user.id, body.data);
  return NextResponse.json({ username: t.username, password: t.password, expiresAt: t.expiresAt, members: listMembers() });
}
