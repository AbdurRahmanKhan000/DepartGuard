import path from "node:path";
import { defineConfig, devices } from "@playwright/test";

const PORT = Number(process.env.E2E_PORT ?? 3210);
const dataDir = path.join(__dirname, ".data", "e2e");
// Increment 3: a second copy of the site with no key for reading pictures and no stand-in reader, as a new installation is.
const NO_KEY_PORT = Number(process.env.E2E_NO_KEY_PORT ?? 3211);
const noKeyDataDir = path.join(__dirname, ".data", "e2e-no-key");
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
    { name: "desktop", testMatch: /(0[1-35-9]|1[1345])-.*\.spec\.ts/, use: { ...devices["Desktop Chrome"], viewport: { width: 1280, height: 900 }, launchOptions } },
    { name: "phone-360", testMatch: /(04|10|12|16)-.*\.spec\.ts/, dependencies: ["desktop"], use: { ...devices["Desktop Chrome"], viewport: { width: 360, height: 740 }, isMobile: true, hasTouch: true, deviceScaleFactor: 2, launchOptions } },
  ],
  webServer: [
    {
      command: `npx tsx tests/support/e2eSetup.ts && npx next start -p ${PORT}`,
      url: `http://localhost:${PORT}/sign-in`,
      reuseExistingServer: false,
      timeout: 180_000,
      // DEPARTGUARD_TEST_READER=stub: pictures are "read" by a stand-in inside the server; no outside service is called.
      // The key is emptied on purpose, so that no test can reach a real service even where a key is set on the machine.
      env: { PGLITE_DATA_DIR: dataDir, DATABASE_URL: "", NODE_ENV: "production", DEPARTGUARD_TEST_READER: "stub", AI_API_KEY: "", AI_PROVIDER: "", AI_MODEL: "" },
      stdout: "pipe", stderr: "pipe",
    },
    {
      command: `npx tsx tests/support/e2eSetup.ts && npx next start -p ${NO_KEY_PORT}`,
      url: `http://localhost:${NO_KEY_PORT}/sign-in`,
      reuseExistingServer: false,
      timeout: 180_000,
      env: { PGLITE_DATA_DIR: noKeyDataDir, E2E_LISTS: "as_stated", DATABASE_URL: "", NODE_ENV: "production", DEPARTGUARD_TEST_READER: "", AI_API_KEY: "", AI_PROVIDER: "", AI_MODEL: "" },
      stdout: "pipe", stderr: "pipe",
    },
  ],
});
