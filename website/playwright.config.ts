import { defineConfig } from "@playwright/test"
export default defineConfig({
  testDir: "./tests",
  timeout: 20000,
  use: {
    browserName: "chromium",
    launchOptions: { executablePath: process.env.CHROMIUM_PATH },
    permissions: ["clipboard-read", "clipboard-write"],
    trace: "retain-on-failure",
  },
})
