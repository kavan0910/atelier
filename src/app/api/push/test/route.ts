import { json, route } from "@/lib/stylist/http";
import { notifyDetailed, pushConfigured } from "@/lib/notify";

/** POST /api/push/test → sends a test notification to every device (and logs it in-app). */
export const POST = route(async (_req, user) => {
  const r = await notifyDetailed(user.id, {
    kind: "system",
    title: "Atelier is on your lock screen",
    body: "Test notification. Morning looks arrive like this.",
    url: "/plan",
  });
  return json({ configured: pushConfigured(), result: r });
});
