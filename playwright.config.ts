import { defineConfig } from "@playwright/test";

/**
 * End-to-end suite. Runs the PRODUCTION build (`npx next build` first) against a throwaway data dir
 * (.e2e-data/, wiped on every run) — never the real ./data. AI keys are stripped so every AI path takes its
 * deterministic no-key fallback, and the background scheduler is off.
 */
const PORT = 3200;
export const BASE_URL = `http://localhost:${PORT}`;
const DATA = ".e2e-data";

const server = [
  `rm -rf ${DATA}`,
  `mkdir -p ${DATA}`,
  `ATELIER_DATA_DIR=${DATA} npx drizzle-kit push --force`,
  [
    "env -u ATELIER_DEV_AUTOLOGIN -u ATELIER_ALLOW_SIGNUP",
    // Set the keys to empty, not just unset: Next loads .env.local but never overrides a variable that's already set,
    // so a developer's real keys in .env.local can't leak into the suite (no paid AI calls, stable no-key paths).
    "ANTHROPIC_API_KEY= GEMINI_API_KEY= GOOGLE_API_KEY= FASHN_API_KEY= VAPID_PUBLIC_KEY= VAPID_PRIVATE_KEY=",
    `ATELIER_DATA_DIR=${DATA} ATELIER_DISABLE_SCHEDULER=1 RP_ID=localhost ORIGIN=${BASE_URL}`,
    `npx next start -p ${PORT}`,
  ].join(" "),
].join(" && ");

const chrome = { channel: "chrome" as const };

export default defineConfig({
  testDir: "e2e",
  outputDir: "test-results/artifacts",
  globalSetup: "./e2e/global-setup.ts",
  // One shared server + SQLite DB: run serially so state-changing flows stay deterministic.
  fullyParallel: false,
  workers: 1,
  retries: 0,
  timeout: 60_000,
  expect: { timeout: 10_000 },
  forbidOnly: !!process.env.CI,
  reporter: [["list"], ["html", { open: "never", outputFolder: "playwright-report" }]],
  use: {
    baseURL: BASE_URL,
    trace: "retain-on-failure",
    screenshot: "only-on-failure",
    // Calm motion makes the curtain/GSAP transitions settle instantly.
    reducedMotion: "reduce",
    locale: "en-GB",
    timezoneId: process.env.TZ || Intl.DateTimeFormat().resolvedOptions().timeZone,
  },
  projects: [
    {
      name: "desktop",
      use: { ...chrome, viewport: { width: 1440, height: 900 }, storageState: `${DATA}/auth/desktop.json` },
    },
    {
      name: "mobile",
      use: {
        ...chrome,
        viewport: { width: 390, height: 844 },
        deviceScaleFactor: 2,
        isMobile: true,
        hasTouch: true,
        storageState: `${DATA}/auth/mobile.json`,
      },
    },
  ],
  webServer: {
    command: server,
    url: `${BASE_URL}/login`,
    reuseExistingServer: false,
    timeout: 120_000,
    stdout: "ignore",
    stderr: "pipe",
  },
});
