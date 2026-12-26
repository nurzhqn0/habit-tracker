import { createRequire } from "node:module";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

export const root = fileURLToPath(new URL("../../../../", import.meta.url));
export const { chromium } = createRequire(join(root, "frontend/package.json"))("@playwright/test");

export const WEB = process.env.WEB ?? "http://localhost:3311";
export const IPHONE_TELEGRAM_INSETS = {
  "--tg-safe-area-inset-top": "47px",
  "--tg-content-safe-area-inset-top": "46px",
  "--tg-safe-area-inset-bottom": "34px",
};

export async function login(page) {
  await page.goto(WEB);
  await page.waitForFunction(() => window.useNuxtApp?.().isHydrating === false);
  await page.getByRole("button", { name: /Dev login/ }).click();
  await page.getByText("Sign in to HabitFlow").waitFor({ state: "detached" });
}
