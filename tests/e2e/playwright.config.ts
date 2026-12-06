import { defineConfig, devices } from "@playwright/test";
import { PORTA_API, PORTA_WEB, REDIS_URL_E2E, URL_API_E2E, URL_WEB_E2E, urlBancoE2e } from "./src/config.js";

const opcoesNode = "--conditions=@radar/source";

export default defineConfig({
  testDir: "./testes",
  globalSetup: "./src/global-setup.ts",
  // A lista mostra o mais recente primeiro; um teste por vez evita que um edital empurre o outro para fora da página.
  workers: 1,
  fullyParallel: false,
  forbidOnly: Boolean(process.env.CI),
  retries: process.env.CI ? 1 : 0,
  reporter: process.env.CI ? [["list"], ["html", { open: "never" }]] : "list",
  use: { baseURL: URL_WEB_E2E, trace: "retain-on-failure" },
  projects: [{ name: "chromium", use: { ...devices["Desktop Chrome"] } }],
  webServer: [
    {
      name: "api",
      command: "pnpm exec tsx src/api-e2e.ts",
      url: `${URL_API_E2E}/healthz`,
      reuseExistingServer: false,
      env: {
        NODE_OPTIONS: opcoesNode,
        DATABASE_URL: urlBancoE2e(),
        REDIS_URL: REDIS_URL_E2E,
        API_PORT: String(PORTA_API),
      },
      stdout: "pipe",
      stderr: "pipe",
    },
    {
      name: "web",
      // Usa o build já feito (`pnpm build`); o `next start` não compila nada.
      command: `pnpm --filter @radar/web exec next start --port ${PORTA_WEB}`,
      url: URL_WEB_E2E,
      reuseExistingServer: false,
      env: { API_URL: URL_API_E2E },
      timeout: 60_000,
    },
  ],
});
