import { NextResponse } from "next/server";
import { destroySession } from "@/lib/auth/sessions";
import { readJson } from "@/lib/auth/http";
import { sameOrigin } from "@/lib/auth/request";

export async function POST(req: Request) {
  if (req.headers.get("content-type")?.includes("application/json")) {
    const parsed = await readJson(req);
    if ("response" in parsed) return parsed.response;
  } else if (!(await sameOrigin())) {
    return NextResponse.json({ error: "Cross-origin request refused" }, { status: 403 });
  }
  await destroySession();
  // Plain <form method="post"> submissions get a redirect; fetch callers get JSON.
  if (req.headers.get("accept")?.includes("text/html")) {
    return NextResponse.redirect(new URL("/login", req.url), 303);
  }
  return NextResponse.json({ ok: true, redirect: "/login" });
}
