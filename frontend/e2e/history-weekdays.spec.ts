import { expect, test, type Page } from "@playwright/test";
import { login } from "./login";

test.use({ timezoneId: "America/New_York", locale: "en-US" });

const BOB = { id: 9999, first_name: "Bob", username: "bob", photo_url: "", since: "2026-01-01T00:00:00" };

const CORS = { "access-control-allow-origin": "http://localhost:3210" };

async function mockGet(page: Page, url: RegExp, json: unknown) {
  await page.route(url, (route) =>
    route.request().method() === "GET" ? route.fulfill({ json, headers: CORS }) : route.continue(),
  );
}

test("history calendar puts each date on its weekday west of UTC", async ({ page }) => {
  await mockGet(page, /\/api\/v1\/friends\/9999$/, {
    ...BOB,
    friend_count: 1,
    summary: { habits: 1, best_streak: 0, today_percent: 0 },
    shared_habits: [
      {
        id: 1, name: "Pages", color: 3, score: 0, streak: 0,
        last7: [-1, -1, -1, -1, -1, -1, -1], last7_done: [false, false, false, false, false, false, false],
        last7_skipped: [false, false, false, false, false, false, false],
      },
    ],
  });
  await mockGet(page, /\/api\/v1\/friends\/9999\/habits\/1$/, {
    id: 1, uuid: "u-1", name: "Pages", question: "", description: "", type: 0, color: 3, position: 0,
    freq_num: 1, freq_den: 1, reminder_hour: null, reminder_min: null, reminder_days: 127,
    target_type: 0, target_value: 0, unit: "", created_at: "2026-01-01T00:00:00",
  });
  await mockGet(page, /\/api\/v1\/friends\/9999\/habits\/1\/stats\/all/, {
    overview: { score_today: 0, score_month_diff: 0, score_year_diff: 0, total_count: 0, streak: 0 },
    scores: [],
    history: { today: "2026-12-22", first_weekday: 0, target_value: 0, target_type: 0, type: 0, entries: {} },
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

  const tuesday = page.locator('button[title="2026-12-22"]');
  const week = tuesday.locator("..");
  await expect(week.locator("button").nth(1)).toHaveAttribute("title", "2026-12-22");
  await expect(week.locator("xpath=../../../following-sibling::div[1]/span")).toHaveText([
    "Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun",
  ]);
  await expect(week.locator("..").locator("button").last()).toHaveAttribute("title", "2026-12-27");
});
