import { defineConfig } from "@playwright/test";

// On macOS, node may run under Rosetta (x64 nvm build) while the uv venv is arm64.
const archPrefix = process.platform === "darwin" ? "arch -arm64 " : "";

export default defineConfig({
  testDir: "./e2e",
  timeout: 60_000,
  retries: 0,
  workers: 1,
  use: {
    baseURL: "http://localhost:3210",
  },
  webServer: [
    {
      command: `cd ../backend && ENVIRONMENT=development DATABASE_URL=sqlite+aiosqlite:///./data/e2e.db TEST_MODE=1 ADMIN_USERNAME=testuser FRONTEND_ORIGIN=http://localhost:3210 ${archPrefix}uv run sh -c 'alembic upgrade head && uvicorn app.main:app --port 8210'`,
      url: "http://localhost:8210/health",
      reuseExistingServer: false,
      timeout: 60_000,
    },
    {
      command:
        "NUXT_PUBLIC_API_BASE=http://localhost:8210/api/v1 NUXT_PUBLIC_ADMIN_USERNAME=testuser PORT=3210 node .output/server/index.mjs",
      url: "http://localhost:3210",
      reuseExistingServer: false,
      timeout: 60_000,
    },
  ],
});
