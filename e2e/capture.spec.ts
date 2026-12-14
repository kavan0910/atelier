import { expect, test } from "./fixtures";

/**
 * "Capture all angles" with Chrome's fake camera (a moving test pattern, never a real person). Pose detection is
 * not asserted: the tracker's model files are refused here, so the flow falls back to manual mode, which is the
 * accessible path anyway. Covers: camera granted, the face ring, manual "Take photo now", the body step, the
 * review screen with retake, saving, Keep new / Go back, and the permission-denied screen.
 */
test.use({
  launchOptions: { args: ["--use-fake-ui-for-media-stream", "--use-fake-device-for-media-stream"] },
  permissions: ["camera"],
});

test.beforeEach(async ({ page }) => {
  // No model downloads in tests: the tracker reports itself unavailable and the manual fallback takes over.
  await page.route(/\/api\/profile\/captures\/runtime\//, (r) => r.fulfill({ status: 503, body: "off" }));
  // Start from no captures (no Origin header: same-origin by default).
  await page.request.delete("/api/profile/captures");
});

test("guided capture: face ring, manual photos, body step, review, save and keep", async ({ page }) => {
  await page.goto("/me/capture?from=me");
  await expect(page.getByRole("heading", { name: "Capture all angles" })).toBeVisible();
  await expect(page.getByTestId("capture-privacy")).toContainText("Nothing leaves it while you capture");

  // Face: camera granted, the ring and circle show, the manual fallback takes photos.
  await page.getByTestId("capture-start-face").click();
  const face = page.getByTestId("capture-step-face");
  await expect(face).toBeVisible();
  await expect(page.getByTestId("capture-circle")).toBeVisible();
  await expect(page.getByTestId("capture-progress")).toHaveText("Face, 0 of 7");
  await expect(page.getByTestId("capture-manual")).toBeVisible({ timeout: 20_000 });
  await expect(page.getByTestId("capture-manual")).toContainText("Automatic tracking isn't available here");
  const take = page.getByTestId("capture-take-now");
  await expect(take).toBeEnabled({ timeout: 15_000 });
  await take.click(); // straight on
  await expect(page.getByTestId("capture-progress")).toHaveText("Face, 1 of 7");
  await page.getByRole("radio", { name: "Turned 30° left" }).click();
  await take.click();
  await expect(page.getByTestId("capture-progress")).toHaveText("Face, 2 of 7");
  await expect(page.getByRole("radio", { name: /Turned 30° left/ })).toHaveAttribute("aria-checked", "false"); // moved on to the next empty angle
  await page.getByTestId("capture-review").click();

  // Body: setup screen, then the live step (manual, with a 5 second timer).
  await expect(page.getByTestId("capture-body-intro")).toContainText("2.5 metres away");
  await page.getByTestId("capture-body-go").click();
  await expect(page.getByTestId("capture-step-body")).toBeVisible();
  await expect(page.getByTestId("capture-manual")).toBeVisible({ timeout: 20_000 });
  await expect(page.getByTestId("capture-take-now")).toHaveText("Take photo in 5 seconds");
  await page.getByTestId("capture-take-now").click();
  await expect(page.getByTestId("capture-progress")).toHaveText("Body turn, 1 of 8", { timeout: 10_000 });
  await page.getByTestId("capture-review").click();

  // Review: frames per angle, retake one, save.
  await expect(page.getByTestId("capture-review-screen")).toBeVisible();
  await expect(page.getByTestId("review-face-0").getByRole("img")).toBeVisible();
  await expect(page.getByTestId("review-face--30").getByRole("img")).toBeVisible();
  await expect(page.getByTestId("review-face-30")).toContainText("Not taken");
  await expect(page.getByTestId("review-body-0").getByRole("img")).toBeVisible();
  await page.getByRole("button", { name: "Retake straight on" }).click();
  await expect(page.getByTestId("capture-step-face")).toBeVisible();
  await expect(page.getByRole("radio", { name: "Straight on" })).toHaveAttribute("aria-checked", "true");
  await expect(page.getByTestId("capture-take-now")).toBeEnabled({ timeout: 15_000 });
  await page.getByTestId("capture-take-now").click();
  await expect(page.getByTestId("capture-review-screen")).toBeVisible(); // a retake returns to review on its own
  await expect(page.getByTestId("capture-save")).toHaveText("Save 3 photos");
  await page.getByTestId("capture-save").click();
  await expect(page.getByTestId("capture-saved")).toContainText("Saved 3 photos");

  const saved = await (await page.request.get("/api/profile/captures")).json();
  expect(saved.current.frames.map((f: { id: string }) => f.id).sort()).toEqual(["body:0", "face:-30", "face:0"]);
  expect(saved.previous).toBeNull();

  // A second capture keeps the first aside until Keep new / Go back.
  await page.goto("/me/capture?from=me");
  await expect(page.getByText(/You have 3 capture photos/)).toBeVisible();
  await page.getByTestId("capture-start-face").click();
  await expect(page.getByTestId("capture-take-now")).toBeEnabled({ timeout: 20_000 });
  await page.getByRole("radio", { name: "Turned 60° right" }).click();
  await page.getByTestId("capture-take-now").click();
  await page.getByTestId("capture-review").click();
  await page.getByRole("button", { name: "Skip to review" }).click();
  await page.getByTestId("capture-save").click();
  await expect(page.getByTestId("capture-decide")).toBeVisible();
  await page.getByRole("button", { name: "Go back to previous" }).click();
  await expect(page.getByRole("heading", { name: "Capture all angles" })).toBeVisible();
  const back = await (await page.request.get("/api/profile/captures")).json();
  expect(back.current.frames).toHaveLength(3);
  expect(back.previous).toBeNull();
});

test("camera permission denied shows what to do", async ({ page }) => {
  await page.addInitScript(() => {
    navigator.mediaDevices.getUserMedia = () => Promise.reject(new DOMException("denied", "NotAllowedError"));
  });
  await page.goto("/me/capture?from=me");
  await page.getByTestId("capture-start-face").click();
  await expect(page.getByTestId("capture-camera-problem")).toContainText("Camera access is off");
  await page.getByRole("button", { name: "Back" }).click();
  await expect(page.getByRole("heading", { name: "Capture all angles" })).toBeVisible();
});

test("entry point: the Me photos section links to the capture", async ({ page }) => {
  await page.goto("/me#photos");
  const link = page.getByTestId("capture-link").first();
  await expect(link).toContainText("Capture all angles");
  await expect(link.getByRole("link", { name: "Start capture" })).toHaveAttribute("href", "/me/capture?from=me");
});
