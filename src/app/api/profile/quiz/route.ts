import { NextResponse } from "next/server";
import { z } from "zod";
import { requireUser } from "@/lib/server/session";
import { updateProfile } from "@/lib/auth/profile";
import { ALL_QUIZ_LOOKS, seedTasteProfile } from "@/lib/auth/style-quiz";
import { jsonError, readJson } from "@/lib/auth/http";

const ids = new Set(ALL_QUIZ_LOOKS.map((l) => l.id));
const Body = z.object({
  answers: z.array(z.object({ lookId: z.string().refine((id) => ids.has(id)), liked: z.boolean() })).max(64),
});

export async function POST(req: Request) {
  const parsed = await readJson(req);
  if ("response" in parsed) return parsed.response;
  const user = await requireUser();
  const body = Body.safeParse(parsed.body);
  if (!body.success) return jsonError(400, "Invalid quiz answers");
  // Last answer per look wins.
  const answers = [...new Map(body.data.answers.map((a) => [a.lookId, a])).values()];
  const tasteProfile = seedTasteProfile(answers);
  const profile = updateProfile(user.id, { styleQuiz: answers, tasteProfile });
  return NextResponse.json({ profile, tasteProfile });
}
