import { expect, test, type Page } from "@playwright/test";

const API_DELAY_MS = 1500;
const SHOWN_WITHIN_MS = 800;

async function goTo(page: Page, label: string) {
  await page.locator("a:visible", { hasText: new RegExp(`^${label}$`) }).first().click();
}

async function expectCachedReturn(
  page: Page,
  visit: () => Promise<void>,
  content: () => Promise<void>,
) {
  await page.route("**/api/v1/**", async (route) => {
    await new Promise((resolve) => setTimeout(resolve, API_DELAY_MS));
    await route.continue();
  });
  await visit();
  await content();
  await expect(page.locator(".animate-spin")).toHaveCount(0);
  await page.unrouteAll({ behavior: "wait" });
}

test("revisiting a page shows its last data at once, with no spinner", async ({ page }) => {
  await page.goto("/");
  await page.getByRole("button", { name: /Dev login/ }).click();
  await page.waitForURL("**/app");

  await page.getByRole("button", { name: "New habit" }).click();
  await page.getByPlaceholder("e.g. Meditate").fill("Cache habit");
  await page.getByRole("button", { name: "Create", exact: true }).click();
  await expect(page.getByText("Cache habit")).toBeVisible();

  await goTo(page, "Rooms");
  await page.getByRole("button", { name: "New room" }).click();
  await page.getByPlaceholder("e.g. Morning Crew").fill("Cache room");
  await page.getByRole("button", { name: "Create", exact: true }).click();
  await page.waitForURL("**/app/rooms/**");
  await page.getByRole("button", { name: "Add room habit" }).click();
  await page.locator("form input").first().fill("Daily reading");
  await page.getByRole("button", { name: "Create", exact: true }).click();
  await expect(page.getByTestId("room-habit-row").getByText("Daily reading")).toBeVisible();

  const apiGets: string[] = [];
  page.on("request", (request) => {
    if (request.method() === "GET" && request.url().includes("/api/v1/")) {
      apiGets.push(new URL(request.url()).pathname.replace("/api/v1", ""));
    }
  });

  await goTo(page, "Rooms");
  await expect(page.getByText("Cache room")).toBeVisible();
  await page.waitForLoadState("networkidle");
  apiGets.length = 0;
  await page.getByText("Cache room").click();
  await expect(page.getByTestId("room-habit-row")).toBeVisible();
  await page.waitForLoadState("networkidle");
  console.log("room open requests:", apiGets.length, apiGets.join(" "));
  expect.soft(apiGets.filter((path) => /^\/rooms\/\d+\/habits$/.test(path))).toHaveLength(1);

  await goTo(page, "Settings");
  await expect(page.getByText("Appearance & tracking")).toBeVisible();
  await goTo(page, "Admin");
  await expect(page.getByText("@testuser")).toBeVisible();
  await goTo(page, "Habits");
  await page.getByText("Cache habit", { exact: true }).click();
  await expect(page.getByText("Best streaks")).toBeVisible();
  await goTo(page, "Habits");
  await page.waitForLoadState("networkidle");

  await expectCachedReturn(
    page,
    () => goTo(page, "Admin"),
    () => expect(page.getByText("@testuser")).toBeVisible({ timeout: SHOWN_WITHIN_MS }),
  );
  await goTo(page, "Habits");
  await expectCachedReturn(
    page,
    () => goTo(page, "Settings"),
    () =>
      expect(page.getByText("Appearance & tracking")).toBeVisible({ timeout: SHOWN_WITHIN_MS }),
  );
  await goTo(page, "Habits");
  await expectCachedReturn(
    page,
    () => page.getByText("Cache habit", { exact: true }).click(),
    () => expect(page.getByText("Best streaks")).toBeVisible({ timeout: SHOWN_WITHIN_MS }),
  );
  await goTo(page, "Habits");
  await expectCachedReturn(
    page,
    async () => {
      await goTo(page, "Rooms");
      await page.getByText("Cache room").click();
    },
    () => expect(page.getByTestId("room-habit-row")).toBeVisible({ timeout: SHOWN_WITHIN_MS }),
  );
});

test("signing out in the app empties the cache", async ({ page }) => {
  await page.goto("/");
  await page.getByRole("button", { name: /Dev login/ }).click();
  await page.waitForURL("**/app");
  await expect(page.getByText("No habits yet").or(page.getByTestId("habit-row").first())).toBeVisible();
  await goTo(page, "Settings");
  await expect(page.getByText("Appearance & tracking")).toBeVisible();

  const cachedKeys = () =>
    page.evaluate(() => Object.keys((window as any).useNuxtApp().$pinia._s.get("cache").entries));
  expect(await cachedKeys()).not.toHaveLength(0);

  await page.evaluate(() => (window as any).useNuxtApp().$pinia._s.get("auth")._setUser(null));
  expect(await cachedKeys()).toHaveLength(0);
});
