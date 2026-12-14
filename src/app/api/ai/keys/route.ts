import { NextResponse } from "next/server";
import { z } from "zod";
import { requireUser } from "@/lib/server/session";
import { jsonError, readJson } from "@/lib/auth/http";
import { removeUserKey, setUserKey, userKeyHints } from "@/lib/ai/user-keys";
import { validApiKey } from "@/lib/ai/key-crypto";
import { KEY_PROVIDERS } from "@/lib/ai/key-policy";

/**
 * A person's own AI keys (Me → AI). Saved encrypted and used only for their account. Responses only ever contain
 * hints ("…abcd"), never a key.
 */
const Provider = z.enum(KEY_PROVIDERS as unknown as ["anthropic", "gemini", "fashn"]);
const PutBody = z.object({ provider: Provider, key: z.string() }).strict();
const DeleteBody = z.object({ provider: Provider }).strict();

export async function PUT(req: Request) {
  const parsed = await readJson(req);
  if ("response" in parsed) return parsed.response;
  const user = await requireUser();
  const body = PutBody.safeParse(parsed.body);
  if (!body.success) return jsonError(400, "Pick Anthropic, Gemini or FASHN and paste a key.");
  if (!validApiKey(body.data.key)) return jsonError(400, "That doesn't look like an API key. Paste the whole key, with no spaces.");
  setUserKey(user.id, body.data.provider, body.data.key);
  return NextResponse.json({ saved: userKeyHints(user.id) });
}

export async function DELETE(req: Request) {
  const parsed = await readJson(req);
  if ("response" in parsed) return parsed.response;
  const user = await requireUser();
  const body = DeleteBody.safeParse(parsed.body);
  if (!body.success) return jsonError(400, "Pick Anthropic, Gemini or FASHN.");
  removeUserKey(user.id, body.data.provider);
  return NextResponse.json({ saved: userKeyHints(user.id) });
}
