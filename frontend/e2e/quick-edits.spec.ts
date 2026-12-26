import { expect, test, type Page } from "@playwright/test";
import { login } from "./login";

const API = "http://localhost:8210/api/v1";
const NAME = "Quick edits";
const seed = { token: "", id: 0 };

test.use({ viewport: { width: 1280, height: 800 }, timezoneId: "UTC" });

const dayKey = (ago: number) => new Date(Date.now() - ago * 86_400_000).toISOString().slice(0, 10);
const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

async function api(method: string, path: string, data?: unknown) {
  const response = await fetch(`${API}${path}`, {
    method,
    headers: { authorization: `Bearer ${seed.token}`, "content-type": "application/json" },
    body: data === undefined ? undefined : JSON.stringify(data),
  });
  expect(response.ok, `${method} ${path}`).toBeTruthy();
  return response.status === 204 ? null : response.json();
}

async function start(page: Page, freq_den: number, skip_days_enabled = false) {
  await login(page);
  seed.token = (await page.context().cookies()).find((c) => c.name === "hf_access")!.value;
  await api("PATCH", "/me/preferences", { show_question_marks: false, skip_days_enabled });
  seed.id = (await api("POST", "/habits", { name: NAME, type: 0, color: 11, freq_num: 1, freq_den })).id;
  await page.goto("/app");
  await expect(cell(page, 0)).toBeVisible();
  await page.waitForLoadState("networkidle");
}

test.afterEach(async () => {
  await api("PATCH", "/me/preferences", { skip_days_enabled: false });
  await api("DELETE", `/habits/${seed.id}`);
});

const cell = (page: Page, ago: number) =>
  page.getByRole("button", { name: new RegExp(`^${NAME}, ${dayKey(ago)}: `) });

async function saved(ago: number) {
  const day = dayKey(ago);
  const [entry] = await api("GET", `/habits/${seed.id}/entries?from=${day}&to=${day}`);
  return entry?.value ?? -1;
}

async function answerSlowly(page: Page, ms: number) {
  await page.route(/\/toggle$/, async (route) => {
    const response = await route.fetch();
    await sleep(ms);
    await route.fulfill({ response }).catch(() => {});
  });
}

async function sortByName(page: Page) {
  const reloaded = page.waitForResponse(/\/habits\/overview/);
  await page.getByRole("button", { name: "Sort" }).click();
  await page.getByRole("menuitemcheckbox", { name: "By name" }).click();
  await reloaded;
}

test("days marked quickly are all saved when the page is closed right after", async ({ page }) => {
  await start(page, 1);
  await answerSlowly(page, 1500);
  for (const ago of [3, 2, 1]) await cell(page, ago).click();
  for (const ago of [3, 2, 1]) await expect(cell(page, ago)).toHaveAccessibleName(/: done$/);
  await sleep(300);
  await page.goto("about:blank");
  await expect.poll(() => Promise.all([3, 2, 1].map(saved))).toEqual([2, 2, 2]);
});

test("two quick taps on one day reach the server in order", async ({ page }) => {
  await start(page, 1, true);
  await answerSlowly(page, 600);
  await cell(page, 1).click();
  await cell(page, 1).click();
  await expect.poll(() => saved(1)).toBe(3);
  await expect(cell(page, 1)).toHaveAccessibleName(/: skipped$/);
});

test("a failed save after a good one shows what the server has", async ({ page }) => {
  await start(page, 7);
  await page.route(/\/toggle$/, async (route) => {
    if (route.request().url().includes(dayKey(0))) return route.abort();
    const response = await route.fetch();
    await sleep(700);
    await route.fulfill({ response });
  });
  await cell(page, 1).click();
  await cell(page, 0).click();
  await expect(page.getByText("Could not save entry").first()).toBeVisible();
  expect(await saved(0)).toBe(1);
  await expect(cell(page, 1)).toHaveAccessibleName(/: done$/);
  await expect(cell(page, 0)).toHaveAccessibleName(/: done automatically$/);
});

test("a save whose answer got lost still shows as saved", async ({ page }) => {
  await start(page, 1);
  await page.route(/\/toggle$/, async (route) => {
    await route.fetch();
    await route.abort();
  });
  await cell(page, 0).click();
  await expect(page.getByText("Could not save entry").first()).toBeVisible();
  expect(await saved(0)).toBe(2);
  await expect(cell(page, 0)).toHaveAccessibleName(/: done$/);
});

test("a failed save goes back when the server cannot be asked either", async ({ page }) => {
  await start(page, 1);
  await page.route(/\/api\/v1\/habits/, (route) => route.abort());
  await cell(page, 0).click();
  await expect(page.getByText("Could not save entry").first()).toBeVisible();
  await expect(cell(page, 0)).toHaveAccessibleName(/: no entry$/);
});

test("sorting keeps a mark whose save is still on its way", async ({ page }) => {
  await start(page, 1);
  let release!: () => void;
  const released = new Promise<void>((resolve) => (release = resolve));
  await page.route(/\/toggle$/, async (route) => {
    await released;
    await route.fulfill({ response: await route.fetch() });
  });
  await cell(page, 1).click();
  await expect(cell(page, 1)).toHaveAccessibleName(/: done$/);
  await sortByName(page);
  await sleep(300);
  await expect(cell(page, 1)).toHaveAccessibleName(/: done$/, { timeout: 100 });
  release();
  await expect.poll(() => saved(1)).toBe(2);
  await page.waitForLoadState("networkidle");
  await expect(cell(page, 1)).toHaveAccessibleName(/: done$/);
});

test("saves that worked show in full when only the read after them fails", async ({ page }) => {
  await start(page, 7);
  for (const ago of [1, 0]) await api("PUT", `/habits/${seed.id}/entries/${dayKey(ago)}`, { value: 2 });
  await page.reload();
  await expect(cell(page, 0)).toHaveAccessibleName(/: done$/);
  await page.waitForLoadState("networkidle");
  await answerSlowly(page, 500);
  await page.route(/\/stats\/all/, (route) => route.fulfill({ status: 502, json: {} }));
  for (const ago of [1, 0]) await cell(page, ago).click();
  for (const ago of [1, 0]) await expect(cell(page, ago)).toHaveAccessibleName(/: not done$/);
  await page.waitForLoadState("networkidle");
  expect(await Promise.all([1, 0].map(saved))).toEqual([0, 0]);
  await expect(cell(page, 3)).toHaveAccessibleName(/: no entry$/);
  for (const ago of [1, 0]) await expect(cell(page, ago)).toHaveAccessibleName(/: not done$/);
});

test("saves answered in reverse all show when the read after them fails", async ({ page }) => {
  await start(page, 1);
  let calls = 0;
  await page.route(/\/toggle$/, async (route) => {
    const wait = calls++ === 0 ? 1000 : 100;
    const response = await route.fetch();
    await sleep(wait);
    await route.fulfill({ response });
  });
  await page.route(/\/stats\/all/, (route) => route.fulfill({ status: 502, json: {} }));
  await cell(page, 1).click();
  await expect.poll(() => saved(1)).toBe(2);
  await cell(page, 0).click();
  const read = page.waitForResponse(/\/stats\/all/);
  await read;
  await sleep(300);
  for (const ago of [1, 0]) await expect(cell(page, ago)).toHaveAccessibleName(/: done$/);
});

test("a day marked on the habit page survives a slow read from the Habits page", async ({ page }) => {
  await start(page, 1);
  await page.goto(`/app/habits/${seed.id}`);
  const history = page.getByLabel("History calendar");
  await expect(history).toBeVisible();
  await page.waitForLoadState("networkidle");
  await page.getByRole("link", { name: "Habits" }).first().click();
  await expect(cell(page, 0)).toBeVisible();
  await page.waitForLoadState("networkidle");
  await answerSlowly(page, 400);
  let release!: () => void;
  const released = new Promise<void>((resolve) => (release = resolve));
  await page.route(/\/stats\/all$/, async (route) => {
    const response = await route.fetch();
    await released;
    await route.fulfill({ response });
  }, { times: 1 });
  const read = page.waitForRequest(/\/stats\/all$/);
  await cell(page, 1).click();
  await cell(page, 0).click();
  await read;
  await page.getByTestId("habit-row").filter({ hasText: NAME }).getByRole("link").click();
  const day = new Date(`${dayKey(3)}T12:00:00Z`).toLocaleDateString("en-US", {
    month: "short", day: "numeric", year: "numeric", timeZone: "UTC",
  });
  const mark = history.locator(`button[aria-label^="${day}"]`);
  const answered = page.waitForResponse(/\/toggle$/);
  await mark.click();
  await answered;
  await expect(mark).toHaveAccessibleName(/: done$/);
  release();
  await sleep(1000);
  await expect(mark).toHaveAccessibleName(/: done$/, { timeout: 100 });
});
