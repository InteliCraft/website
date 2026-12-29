import { defineConfig } from "@playwright/test";
export default defineConfig({
  testDir: "tests",
  workers: 1,
  timeout: 30000,
  use: {
    baseURL: "http://localhost:4321",
    launchOptions: { executablePath: process.env.CHROMIUM_PATH },
  },
  webServer: { command: "npm run dev", url: "http://localhost:4321", timeout: 240000 },
});
