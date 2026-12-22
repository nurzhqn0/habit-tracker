import { expect, type Page } from "@playwright/test";

/** Waits for hydration first: an earlier click is lost, and since a logged-out
 *  visit already ends on /app, waiting for the URL would not notice. */
export async function login(page: Page) {
  await page.goto("/");
  await expect(page.getByText("Sign in to HabitFlow")).toBeVisible();
  await page.waitForFunction(
    () =>
      (window as { useNuxtApp?: () => { isHydrating?: boolean } }).useNuxtApp?.().isHydrating === false,
  );
  await page.getByRole("button", { name: /Dev login/ }).click();
  await expect(page.getByText("Sign in to HabitFlow")).toHaveCount(0);
  await page.waitForURL("**/app");
}
