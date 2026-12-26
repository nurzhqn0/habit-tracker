import { expect, type Page } from "@playwright/test";

const API = "http://localhost:8210/api/v1";

/** Every test signs in as the same user, so the view is set first. Otherwise the first-time
 *  chooser, or a view that an earlier test left behind, would decide what the page shows. */
async function setHabitsView(view: "table" | "cards") {
  const signIn = await fetch(`${API}/auth/test-login`, { method: "POST" });
  const { access_token } = await signIn.json();
  const saved = await fetch(`${API}/me/preferences`, {
    method: "PATCH",
    headers: { authorization: `Bearer ${access_token}`, "content-type": "application/json" },
    body: JSON.stringify({ habits_view: view }),
  });
  expect(saved.ok, "set the habits view").toBeTruthy();
}

/** Waits for hydration first: an earlier click is lost, and since a logged-out
 *  visit already ends on /app, waiting for the URL would not notice. */
export async function login(page: Page, view: "table" | "cards" = "table") {
  await setHabitsView(view);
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
