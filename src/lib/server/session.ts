import "server-only";
import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { db, schema } from "@/lib/db/client";
import { eq } from "drizzle-orm";
import { getSessionUser } from "@/lib/auth/sessions";
import { DEV_USER_ID, devAutologinEnabled } from "@/lib/auth/constants";

export type CurrentUser = { id: string; email: string; displayName: string };

/**
 * CONTRACT used by every server route/action: returns the signed-in user or redirects to /login.
 * Reads the session cookie, so in Server Components call it inside a <Suspense> boundary
 * (Cache Components). Dev escape hatch: ATELIER_DEV_AUTOLOGIN=1 falls back to a local dev user.
 */
export async function requireUser(): Promise<CurrentUser> {
  const user = await getSessionUser();
  if (user) return user;
  if (devAutologinEnabled()) return devUser();
  redirect("/login");
}

/** Like requireUser() but returns null instead of redirecting. */
export async function getUser(): Promise<CurrentUser | null> {
  const user = await getSessionUser();
  if (user) return user;
  if (devAutologinEnabled()) return devUser();
  return null;
}

async function devUser(): Promise<CurrentUser> {
  await cookies(); // keep this a request-time read
  const existing = db.select().from(schema.users).where(eq(schema.users.id, DEV_USER_ID)).get();
  if (existing) return { id: existing.id, email: existing.email, displayName: existing.displayName };
  db.insert(schema.users).values({ id: DEV_USER_ID, email: "dev@localhost", displayName: "You" }).run();
  db.insert(schema.profiles).values({ userId: DEV_USER_ID }).onConflictDoNothing().run();
  return { id: DEV_USER_ID, email: "dev@localhost", displayName: "You" };
}
