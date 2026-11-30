import react from "@vitejs/plugin-react";
import { defineConfig } from "vitest/config";

// The API serves the built app from its wwwroot folder (ADR 0004). During development, Vite serves the app and
// forwards API calls to the API running on its development port.
const api = "http://localhost:5292";

export default defineConfig({
  plugins: [react()],
  server: {
    port: 5173,
    proxy: {
      "/api": api,
      "/healthz": api,
      "/readyz": api,
    },
  },
  build: {
    outDir: "dist",
    sourcemap: true,
    // Screens load their code when first opened (VEY-119), but the styles stay one stylesheet, loaded up front: many
    // components are styled by the stylesheet of the feature that owns them (scripts/check-css-owners.mjs), not by one
    // they import, so a screen's code must never arrive without the styles it relies on.
    cssCodeSplit: false,
  },
  test: {
    environment: "jsdom",
    setupFiles: ["./src/test/setup.ts"],
    // The browser's zone is the default time zone of every screen (VEY-22); tests run in UTC wherever they run.
    env: { TZ: "UTC" },
    css: false,
    // Playwright runs the end-to-end tests in e2e/; Vitest runs only the unit and component tests.
    include: ["src/**/*.test.{ts,tsx}"],
  },
});
