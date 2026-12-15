import { defineConfig, devices } from "@playwright/test";

// End-to-end tests run the built app in a real browser at the four sizes every screen must support
// (AGENTS.md section 5). The REST API is answered by the tests themselves (e2e/api.ts), so the suite needs no
// database; the API's own behaviour is covered by the backend integration tests.
// Each checkout can run its own suite at once on a port of its own (E2E_PORT), since a running server is reused.
// The config runs in Node, but the app's type check has no Node types; this is the one part of them it reads.
declare const process: { env: Record<string, string | undefined> };
const port = Number(process.env.E2E_PORT ?? 4174);

export default defineConfig({
  testDir: "e2e",
  fullyParallel: true,
  // On CI each failure is also an annotation on the job (VEY-243): its test, place, and error, readable by anyone,
  // while the job's log needs a signed-in GitHub account.
  reporter: process.env.CI ? [["list"], ["github"]] : "list",
  // A CI runner has two cores for every worker's browser: a test that fails once there and passes again is reported as
  // flaky, still named in its annotation, instead of failing the run (VEY-243). Here a failure fails at once.
  retries: process.env.CI ? 1 : 0,
  // A CI runner starting every worker at once can take more than the default 5 seconds to load the app; a wrong
  // screen still fails, only later.
  expect: { timeout: 10_000 },
  use: {
    baseURL: `http://localhost:${port}`,
    // The browser's zone is the default time zone of every screen (VEY-22); the suite runs in UTC unless a test asks.
    timezoneId: "UTC",
    trace: "retain-on-failure",
  },
  projects: [
    { name: "desktop", use: { ...devices["Desktop Chrome"], viewport: { width: 1440, height: 900 } } },
    // A wide desktop (ADR 0058): monitoring screens use the whole window, so a layout that only works up to a laptop
    // shows here as stretched panels or a sideways scroll.
    { name: "wide", use: { ...devices["Desktop Chrome"], viewport: { width: 2560, height: 1440 } } },
    // A landscape tablet: below the 1200 px breakpoint, so the record opens as a drawer.
    { name: "tablet", use: { ...devices["Desktop Chrome"], viewport: { width: 1024, height: 768 }, hasTouch: true } },
    { name: "phone", use: { ...devices["Pixel 7"], viewport: { width: 390, height: 844 } } },
  ],
  webServer: {
    command: `npx vite build && npx vite preview --port ${port} --strictPort`,
    port,
    reuseExistingServer: true,
  },
});
