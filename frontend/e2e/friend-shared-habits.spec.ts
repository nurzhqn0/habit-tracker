import { expect, test, type Page } from "@playwright/test";

const BOB = { id: 9999, first_name: "Bob", username: "bob", photo_url: "", since: "2026-01-01T00:00:00" };

const CORS = { "access-control-allow-origin": "http://localhost:3210" };

async function mockGet(page: Page, url: RegExp, json: unknown) {
  await page.route(url, (route) =>
    route.request().method() === "GET" ? route.fulfill({ json, headers: CORS }) : route.continue(),
  );
}

async function login(page: Page) {
  await page.goto("/");
  await page.getByRole("button", { name: /Dev login/ }).click();
  await page.waitForURL("**/app");
}

test("friend page colors the dots the server marks done, whatever the stored value", async ({ page }) => {
  await mockGet(page, /\/api\/v1\/friends\/9999$/, {
    ...BOB,
    friend_count: 1,
    summary: { habits: 2, best_streak: 1, today_percent: 50 },
    shared_habits: [
      {
        id: 1, name: "Pages", color: 3, score: 0.5, streak: 1,
        last7: [-1, -1, -1, -1, -1, -1, 10000], last7_done: [false, false, false, false, false, false, true],
      },
      {
        id: 2, name: "Run", color: 5, score: 0.1, streak: 0,
        last7: [-1, -1, -1, -1, -1, -1, 2], last7_done: [false, false, false, false, false, false, false],
      },
    ],
  });
  await mockGet(page, /\/api\/v1\/friends$/, [BOB]);
  await login(page);
  await page.locator("a:visible", { hasText: /^Profile$/ }).first().click();
  await page.getByRole("link", { name: /Bob/ }).click();
  await page.waitForURL("**/app/friends/9999");

  const rows = page.getByTestId("shared-habit-row");
  await expect(rows).toHaveCount(2);
  const colored = (name: string) => rows.filter({ hasText: name }).locator("span[style*='background-color']");
  await expect(colored("Pages")).toHaveCount(1);
  await expect(colored("Run")).toHaveCount(0);
});

test("share controls are named for what they do", async ({ page }) => {
  await mockGet(page, /\/api\/v1\/friends$/, [BOB]);
  await login(page);

  await page.getByRole("button", { name: "New habit" }).click();
  await page.getByPlaceholder("e.g. Meditate").fill("Named controls");
  await page.getByRole("button", { name: "Create", exact: true }).click();
  await page.getByText("Named controls", { exact: true }).click();
  await page.waitForURL("**/app/habits/**");
  await page.getByRole("button", { name: "Edit" }).click();

  await expect(page.getByRole("switch", { name: "All friends" })).toBeVisible();
  await expect(page.getByRole("checkbox", { name: "Bob" })).toBeVisible();
});

test("edit clicked before the habit has loaded still opens the share controls", async ({ page }) => {
  await mockGet(page, /\/api\/v1\/friends$/, [BOB]);
  await login(page);

  await page.getByRole("button", { name: "New habit" }).click();
  await page.getByPlaceholder("e.g. Meditate").fill("Slow habit");
  await page.getByRole("button", { name: "Create", exact: true }).click();
  await page.route(/\/api\/v1\/habits\/\d+$/, async (route) => {
    await new Promise((resolve) => setTimeout(resolve, 1500));
    await route.continue();
  });
  await page.getByText("Slow habit", { exact: true }).click();
  await page.waitForURL("**/app/habits/**");
  await page.getByRole("button", { name: "Edit" }).click();
  await expect(page.getByRole("switch", { name: "All friends" })).toBeVisible();
});
