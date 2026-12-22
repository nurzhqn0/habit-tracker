import { expect, test, type Page } from "@playwright/test";
import { login } from "./login";

const BOB = { id: 9999, first_name: "Bob", username: "bob", photo_url: "", since: "2026-01-01T00:00:00" };

const CORS = { "access-control-allow-origin": "http://localhost:3210" };

async function mockGet(page: Page, url: RegExp, json: unknown) {
  await page.route(url, (route) =>
    route.request().method() === "GET" ? route.fulfill({ json, headers: CORS }) : route.continue(),
  );
}

test("friend page colors the dots the server marks done, whatever the stored value", async ({ page }) => {
  await mockGet(page, /\/api\/v1\/friends\/9999$/, {
    ...BOB,
    friend_count: 1,
    summary: { habits: 3, best_streak: 1, today_percent: 33 },
    shared_habits: [
      {
        id: 1, name: "Pages", color: 3, score: 0.5, streak: 1,
        last7: [-1, -1, -1, -1, -1, -1, 10000], last7_done: [false, false, false, false, false, false, true],
        last7_skipped: [false, false, false, false, false, false, false],
      },
      {
        id: 2, name: "Run", color: 5, score: 0.1, streak: 0,
        last7: [-1, -1, -1, -1, -1, -1, 2], last7_done: [false, false, false, false, false, false, false],
        last7_skipped: [false, false, false, false, false, false, false],
      },
      {
        id: 3, name: "Swim", color: 7, score: 0.3, streak: 0,
        last7: [-1, -1, -1, -1, -1, 3, 2], last7_done: [false, false, false, false, false, false, true],
        last7_skipped: [false, false, false, false, false, true, false],
      },
    ],
  });
  await mockGet(page, /\/api\/v1\/friends$/, [BOB]);
  await login(page);
  await page.locator("a:visible", { hasText: /^Profile$/ }).first().click();
  await page.getByRole("link", { name: /Bob/ }).click();
  await page.waitForURL("**/app/friends/9999");

  const rows = page.getByTestId("shared-habit-row");
  await expect(rows).toHaveCount(3);
  const colored = (name: string) => rows.filter({ hasText: name }).locator("span[style*='background-color']");
  await expect(colored("Pages")).toHaveCount(1);
  await expect(colored("Run")).toHaveCount(0);

  const looks = await rows
    .filter({ hasText: "Swim" })
    .locator("span.rounded-full")
    .evaluateAll((dots) =>
      dots.map((dot) => {
        const { backgroundColor, boxShadow } = getComputedStyle(dot);
        return `${backgroundColor} ${boxShadow}`;
      }),
    );
  const [empty, skipped, done] = [looks[0], looks[5], looks[6]];
  expect(skipped).not.toBe(empty);
  expect(skipped).not.toBe(done);
});

test("tapping a shared habit row opens the friend's read-only stats", async ({ page }) => {
  const habit = {
    id: 1, uuid: "u-1", name: "Pages", question: "", description: "", type: 0, color: 3, position: 0,
    freq_num: 1, freq_den: 1, reminder_hour: null, reminder_min: null, reminder_days: 127,
    target_type: 0, target_value: 0, unit: "", created_at: "2026-01-01T00:00:00",
  };
  await mockGet(page, /\/api\/v1\/friends\/9999$/, {
    ...BOB,
    friend_count: 1,
    summary: { habits: 1, best_streak: 4, today_percent: 100 },
    shared_habits: [
      {
        id: 1, name: "Pages", color: 3, score: 0.5, streak: 4,
        last7: [-1, -1, -1, 2, 2, 2, 2], last7_done: [false, false, false, true, true, true, true],
        last7_skipped: [false, false, false, false, false, false, false],
      },
    ],
  });
  await mockGet(page, /\/api\/v1\/friends\/9999\/habits\/1$/, habit);
  await mockGet(page, /\/api\/v1\/friends\/9999\/habits\/1\/stats\/all/, {
    overview: { score_today: 0.5, score_month_diff: 0.1, score_year_diff: 0.2, total_count: 4, streak: 4 },
    scores: [],
    history: { today: "2026-06-10", first_weekday: 0, target_value: 0, target_type: 0, type: 0, entries: {} },
    bar: [],
    weekdays: [0, 1, 2, 3, 4, 5, 6].map((weekday) => ({ weekday, value: 0 })),
    frequency: [],
    streaks: [],
    target: [],
    notes: [],
  });
  await mockGet(page, /\/api\/v1\/friends$/, [BOB]);
  await login(page);
  await page.locator("a:visible", { hasText: /^Profile$/ }).first().click();
  await page.getByRole("link", { name: /Bob/ }).click();
  await page.waitForURL("**/app/friends/9999");

  await page.getByTestId("shared-habit-row").getByRole("link", { name: /Pages/ }).click();
  await page.waitForURL("**/app/friends/9999/habits/1");

  await expect(page.getByText("current streak")).toBeVisible();
  await expect(page.getByText("strength")).toBeVisible();
  await expect(page.getByText("Notes", { exact: true })).toHaveCount(0);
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

const SHARES = [
  { habit_id: 11, name: "Read", color: 3, shared: false, all_friends: false },
  { habit_id: 12, name: "Swim", color: 5, shared: true, all_friends: false },
  { habit_id: 13, name: "Walk", color: 7, shared: false, all_friends: true },
];

async function openBobWithShares(page: Page) {
  await mockGet(page, /\/api\/v1\/friends\/9999$/, {
    ...BOB, friend_count: 1, summary: null, shared_habits: [],
  });
  await mockGet(page, /\/api\/v1\/friends\/9999\/shares$/, SHARES);
  await mockGet(page, /\/api\/v1\/friends$/, [BOB]);
  await login(page);
  await page.locator("a:visible", { hasText: /^Profile$/ }).first().click();
  await page.getByRole("link", { name: /Bob/ }).click();
  await page.waitForURL("**/app/friends/9999");
}

test("flipping a share switch saves it at once", async ({ page }) => {
  const calls: string[] = [];
  await page.route(/\/api\/v1\/friends\/9999\/shares\/\d+$/, (route) => {
    calls.push(`${route.request().method()} ${new URL(route.request().url()).pathname}`);
    return route.fulfill({ status: 204, headers: CORS });
  });
  await openBobWithShares(page);

  await expect(page.getByText("You share with Bob")).toBeVisible();
  await expect(page.getByRole("switch", { name: "Swim" })).toBeChecked();
  await expect(page.getByRole("switch", { name: "Walk" })).toBeChecked();
  await expect(page.getByRole("switch", { name: "Walk" })).toBeDisabled();
  await expect(page.getByTestId("friend-share-row").filter({ hasText: "Walk" })).toContainText("All friends");

  await page.getByRole("switch", { name: "Read" }).click();
  await expect(page.getByRole("switch", { name: "Read" })).toBeChecked();
  await page.getByRole("switch", { name: "Swim" }).click();
  await expect(page.getByRole("switch", { name: "Swim" })).not.toBeChecked();

  await expect.poll(() => calls).toEqual([
    "PUT /api/v1/friends/9999/shares/11",
    "DELETE /api/v1/friends/9999/shares/12",
  ]);
});

test("a failed share request flips the switch back", async ({ page }) => {
  await page.route(/\/api\/v1\/friends\/9999\/shares\/\d+$/, (route) =>
    route.fulfill({ status: 500, json: { detail: "boom" }, headers: CORS }),
  );
  await openBobWithShares(page);

  await page.getByRole("switch", { name: "Read" }).click();

  await expect(page.getByText("Could not update sharing", { exact: true })).toBeVisible();
  await expect(page.getByRole("switch", { name: "Read" })).not.toBeChecked();
});
