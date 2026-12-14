import { Suspense } from "react";
import type { Metadata } from "next";
import { requireUser } from "@/lib/server/session";
import { getProfile } from "@/lib/auth/profile";
import { listPasskeys } from "@/lib/auth/webauthn";
import { findUserById, isOwner } from "@/lib/auth/users";
import { MeStudio } from "@/components/me/me-studio";
import { toClientProfile } from "@/components/me/types";
import { Spinner } from "@/components/ui/spinner";

export const metadata: Metadata = { title: "Me, Atelier" };

export default function MePage() {
  return (
    <Suspense
      fallback={
        <main className="grid min-h-[60dvh] place-items-center">
          <Spinner label="Loading your profile" />
        </main>
      }
    >
      <Me />
    </Suspense>
  );
}

async function Me() {
  const user = await requireUser();
  const profile = toClientProfile(getProfile(user.id));
  return (
    <MeStudio
      profile={profile}
      displayName={user.displayName}
      passkeys={listPasskeys(user.id)}
      hasPassword={!!findUserById(user.id)?.passwordHash}
      isOwner={isOwner(user.id)}
    />
  );
}
