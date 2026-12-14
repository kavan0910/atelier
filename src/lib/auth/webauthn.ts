import "server-only";
import {
  generateAuthenticationOptions,
  generateRegistrationOptions,
  verifyAuthenticationResponse,
  verifyRegistrationResponse,
  type AuthenticationResponseJSON,
  type RegistrationResponseJSON,
} from "@simplewebauthn/server";
import { eq } from "drizzle-orm";
import { db, schema } from "@/lib/db/client";
import { RP_NAME, expectedOrigins, rpIdForHost, rpIds } from "./constants";
import { consumeChallenge, saveChallenge } from "./challenges";
import { requestHost } from "./request";

export function listPasskeys(userId: string) {
  return db
    .select({ id: schema.passkeys.id, createdAt: schema.passkeys.createdAt, transports: schema.passkeys.transports })
    .from(schema.passkeys)
    .where(eq(schema.passkeys.userId, userId))
    .all();
}

export async function registrationOptions(user: { id: string; email: string; displayName: string }) {
  const existing = db.select().from(schema.passkeys).where(eq(schema.passkeys.userId, user.id)).all();
  const options = await generateRegistrationOptions({
    rpName: RP_NAME,
    rpID: rpIdForHost(await requestHost()),
    userName: user.email,
    userDisplayName: user.displayName,
    userID: new TextEncoder().encode(user.id),
    attestationType: "none",
    excludeCredentials: existing.map((p) => ({ id: p.id, transports: p.transports ?? undefined })),
    authenticatorSelection: { residentKey: "required", userVerification: "preferred" },
  });
  await saveChallenge({ challenge: options.challenge, purpose: "register", userId: user.id });
  return options;
}

export async function verifyRegistration(userId: string, response: RegistrationResponseJSON): Promise<boolean> {
  const pending = await consumeChallenge("register");
  if (!pending || pending.userId !== userId) return false;
  const v = await verifyRegistrationResponse({
    response,
    expectedChallenge: pending.challenge,
    expectedOrigin: expectedOrigins(),
    expectedRPID: rpIds(),
    requireUserVerification: false,
  });
  if (!v.verified) return false;
  const { credential } = v.registrationInfo;
  db.insert(schema.passkeys)
    .values({
      id: credential.id,
      userId,
      publicKey: Buffer.from(credential.publicKey).toString("base64url"),
      counter: credential.counter,
      transports: credential.transports ?? response.response.transports ?? null,
    })
    .onConflictDoNothing()
    .run();
  return true;
}

export async function authenticationOptions() {
  // Discoverable credentials: no allowCredentials, so the browser offers any Atelier passkey.
  const options = await generateAuthenticationOptions({
    rpID: rpIdForHost(await requestHost()),
    userVerification: "preferred",
  });
  await saveChallenge({ challenge: options.challenge, purpose: "login" });
  return options;
}

/** Returns the user id on success. */
export async function verifyAuthentication(response: AuthenticationResponseJSON): Promise<string | null> {
  const pending = await consumeChallenge("login");
  if (!pending) return null;
  const pk = db.select().from(schema.passkeys).where(eq(schema.passkeys.id, response.id)).get();
  if (!pk) return null;
  const v = await verifyAuthenticationResponse({
    response,
    expectedChallenge: pending.challenge,
    expectedOrigin: expectedOrigins(),
    expectedRPID: rpIds(),
    credential: {
      id: pk.id,
      publicKey: new Uint8Array(Buffer.from(pk.publicKey, "base64url")),
      counter: pk.counter,
      transports: pk.transports ?? undefined,
    },
    requireUserVerification: false,
  });
  if (!v.verified) return null;
  db.update(schema.passkeys).set({ counter: v.authenticationInfo.newCounter }).where(eq(schema.passkeys.id, pk.id)).run();
  return pk.userId;
}
