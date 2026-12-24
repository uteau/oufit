import { defineConfig } from "@playwright/test";

export default defineConfig({
  testDir: "tests/navegador",
  timeout: 20_000,
  fullyParallel: true,
  workers: 3,
  forbidOnly: true,
  use: { viewport: { width: 390, height: 844 }, locale: "es" },
});
