import path from "node:path";
import { defineConfig, devices } from "@playwright/test";

const PORT = Number(process.env.E2E_PORT ?? 3210);
const dataDir = path.join(__dirname, ".data", "e2e");
const executablePath = process.env.CHROMIUM_PATH || undefined; // set only where the browser is not installed by Playwright itself
const launchOptions = executablePath ? { executablePath } : {};

export default defineConfig({
  testDir: "tests/system",
  fullyParallel: false,
  workers: 1,
  retries: 0,
  timeout: 120_000,
  expect: { timeout: 15_000 },
  reporter: [["list"], ["json", { outputFile: "reports/playwright.json" }]],
  globalSetup: "./tests/support/e2eGlobalSetup.ts",
  use: { baseURL: `http://localhost:${PORT}`, trace: "off", screenshot: "only-on-failure", launchOptions },
  projects: [
    { name: "desktop", testMatch: /0[1-35-9]-.*\.spec\.ts/, use: { ...devices["Desktop Chrome"], viewport: { width: 1280, height: 900 }, launchOptions } },
    { name: "phone-360", testMatch: /04-.*\.spec\.ts/, dependencies: ["desktop"], use: { ...devices["Desktop Chrome"], viewport: { width: 360, height: 740 }, isMobile: true, hasTouch: true, deviceScaleFactor: 2, launchOptions } },
  ],
  webServer: {
    command: `npx tsx tests/support/e2eSetup.ts && npx next start -p ${PORT}`,
    url: `http://localhost:${PORT}/sign-in`,
    reuseExistingServer: false,
    timeout: 180_000,
    env: { PGLITE_DATA_DIR: dataDir, DATABASE_URL: "", NODE_ENV: "production" },
    stdout: "pipe", stderr: "pipe",
  },
});
