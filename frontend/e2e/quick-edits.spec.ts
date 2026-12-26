import { expect, test, type Page } from "@playwright/test";
import { login } from "./login";

const API = "http://localhost:8210/api/v1";
const NAME = "Quick edits";
const seed = { token: "", id: 0, room: 0 };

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
  await api("PATCH", "/me/preferences", { skip_days_enabled: false, show_question_marks: false });
  await api("DELETE", `/habits/${seed.id}`);
  if (seed.room) await api("DELETE", `/rooms/${seed.room}`);
  seed.room = 0;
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
  await expect.poll(() => saved(0)).toBe(1);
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
  await expect.poll(() => Promise.all([1, 0].map(saved))).toEqual([0, 0]);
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

async function holdToggles(page: Page) {
  let release!: () => void;
  const released = new Promise<void>((resolve) => (release = resolve));
  await page.route(/\/toggle$/, async (route) => {
    await released;
    await route.fulfill({ response: await route.fetch() });
  });
  return release;
}

const longDay = (ago: number) =>
  new Date(`${dayKey(ago)}T12:00:00Z`).toLocaleDateString("en-US", {
    month: "short", day: "numeric", year: "numeric", timeZone: "UTC",
  });
const past = (page: Page, ago: number) =>
  page.getByLabel("History calendar").locator(`button[aria-label^="${longDay(ago)}"]`);

async function openHabitPage(page: Page) {
  await page.goto(`/app/habits/${seed.id}`);
  await expect(past(page, 0)).toBeVisible();
  await page.waitForLoadState("networkidle");
}

for (const [from, value, to] of [["done", 2, "skipped"], ["skipped", 3, "not done"], ["not done", 0, "no entry"]] as const) {
  test(`with skip days and question marks on, a tap on ${from} shows ${to} at once`, async ({ page }) => {
    await start(page, 1);
    await api("PATCH", "/me/preferences", { skip_days_enabled: true, show_question_marks: true });
    await api("PUT", `/habits/${seed.id}/entries/${dayKey(1)}`, { value });
    await page.reload();
    await expect(cell(page, 1)).toHaveAccessibleName(new RegExp(`: ${from}$`));
    await page.waitForLoadState("networkidle");
    const release = await holdToggles(page);
    await cell(page, 1).click();
    await sleep(200);
    await expect(cell(page, 1)).toHaveAccessibleName(new RegExp(`: ${to}$`), { timeout: 100 });
    const answered = page.waitForResponse(/\/toggle$/);
    release();
    await answered;
    await sleep(200);
    await expect(cell(page, 1)).toHaveAccessibleName(new RegExp(`: ${to}$`));
  });
}

test("with skip days on, a tap on a done day in a room shows skipped at once", async ({ page }) => {
  await start(page, 1, true);
  seed.room = (await api("POST", "/rooms", { name: "Quick room", description: "" })).id;
  const habit = await api("POST", `/rooms/${seed.room}/habits`, { name: NAME, type: 0, color: 4, freq_num: 1, freq_den: 1 });
  await api("PUT", `/rooms/${seed.room}/habits/${habit.id}/entries/${dayKey(1)}`, { value: 2 });
  await page.goto(`/app/rooms/${seed.room}`);
  await expect(cell(page, 1)).toHaveAccessibleName(/: done$/);
  await page.waitForLoadState("networkidle");
  const release = await holdToggles(page);
  await cell(page, 1).click();
  await sleep(200);
  await expect(cell(page, 1)).toHaveAccessibleName(/: skipped$/, { timeout: 100 });
  const answered = page.waitForResponse(/\/toggle$/);
  release();
  await answered;
  await sleep(200);
  await expect(cell(page, 1)).toHaveAccessibleName(/: skipped$/);
});

test("on the habit page a tap shows at once and quick taps all stay", async ({ page }) => {
  await start(page, 1);
  await openHabitPage(page);
  let calls = 0;
  await page.route(/\/toggle$/, async (route) => {
    const wait = calls++ === 0 ? 1200 : 100;
    const response = await route.fetch();
    await sleep(wait);
    await route.fulfill({ response });
  });
  for (const ago of [3, 2, 1]) {
    await past(page, ago).click();
    await expect(past(page, ago)).toHaveAccessibleName(/: done$/, { timeout: 80 });
  }
  const until = Date.now() + 2500;
  while (Date.now() < until) {
    for (const ago of [3, 2, 1]) expect(await past(page, ago).getAttribute("aria-label")).toMatch(/: done$/);
  }
  expect(await Promise.all([3, 2, 1].map(saved))).toEqual([2, 2, 2]);
});

test("on the habit page a failed save after a good one shows what the server has", async ({ page }) => {
  await start(page, 7);
  await openHabitPage(page);
  await page.route(/\/toggle$/, async (route) => {
    if (route.request().url().includes(dayKey(0))) return route.abort();
    const response = await route.fetch();
    await sleep(700);
    await route.fulfill({ response });
  });
  await past(page, 1).click();
  await past(page, 0).click();
  await expect(page.getByText("Could not save entry").first()).toBeVisible();
  await expect(past(page, 1)).toHaveAccessibleName(/: done$/);
  await expect(past(page, 0)).toHaveAccessibleName(/: done automatically$/);
});

test("on the habit page a failed save goes back when the server cannot be asked either", async ({ page }) => {
  await start(page, 1);
  await openHabitPage(page);
  await page.route(/\/api\/v1\/habits/, (route) => route.abort());
  const before = await past(page, 0).getAttribute("aria-label");
  await past(page, 0).click();
  await expect(page.getByText("Could not save entry").first()).toBeVisible();
  await expect(past(page, 0)).toHaveAccessibleName(before!);
});

const setVisible = (page: Page, state: string) =>
  page.evaluate((value) => {
    Object.defineProperty(document, "visibilityState", { value, configurable: true });
    document.dispatchEvent(new Event("visibilitychange"));
  }, state);

for (const [how, leave] of [
  ["the app is hidden", (page: Page) => setVisible(page, "hidden")],
  ["the person signs out", (page: Page) => page.evaluate(() => (window as any).useNuxtApp().$pinia._s.get("auth").logout())],
] as const) {
  test(`a second tap on one day is saved when ${how} before the first is answered`, async ({ page }) => {
    await start(page, 1);
    await page.route(/\/toggle$/, async (route) => {
      const response = await route.fetch();
      await sleep(8000);
      await route.fulfill({ response }).catch(() => {});
    }, { times: 1 });
    await cell(page, 1).click();
    await expect.poll(() => saved(1)).toBe(2);
    await cell(page, 1).click();
    await expect(cell(page, 1)).toHaveAccessibleName(/: not done$/);
    await leave(page);
    await expect.poll(() => saved(1)).toBe(0);
  });
}

test("with skip days on, a habit page opened directly shows skipped at once", async ({ page }) => {
  await start(page, 1, true);
  await api("PUT", `/habits/${seed.id}/entries/${dayKey(1)}`, { value: 2 });
  await openHabitPage(page);
  const release = await holdToggles(page);
  await past(page, 1).click();
  await sleep(200);
  await expect(past(page, 1)).toHaveAccessibleName(/: skipped$/, { timeout: 100 });
  const answered = page.waitForResponse(/\/toggle$/);
  release();
  await answered;
  await expect.poll(() => saved(1)).toBe(3);
});

/** The first edit is slow to reach the server, so anything sent beside it gets there first. */
async function delayFirstEdit(page: Page) {
  let calls = 0;
  await page.route(/\/entries\/[\d-]+(\/toggle)?$/, async (route) => {
    if (calls++ === 0) await sleep(1200);
    await route.fulfill({ response: await route.fetch() });
  });
}

test("two taps on one day keep the second when the app is hidden and shown again", async ({ page }) => {
  await start(page, 1);
  await delayFirstEdit(page);
  await cell(page, 1).click();
  await cell(page, 1).click();
  await setVisible(page, "hidden");
  await setVisible(page, "visible");
  await sleep(2500);
  expect(await saved(1)).toBe(0);
  await expect(cell(page, 1)).toHaveAccessibleName(/: not done$/);
});

test("the last of three numbers for one day stays when the app is hidden and shown again", async ({ page }) => {
  await start(page, 1);
  await api("DELETE", `/habits/${seed.id}`);
  seed.id = (await api("POST", "/habits", {
    name: NAME, type: 1, color: 11, freq_num: 1, freq_den: 1, target_type: 0, target_value: 10, unit: "km",
  })).id;
  await page.reload();
  await page.waitForLoadState("networkidle");
  await delayFirstEdit(page);
  for (const value of ["5", "7", "9"]) {
    await cell(page, 1).click();
    await page.getByRole("spinbutton", { name: "Value" }).fill(value);
    await page.getByRole("button", { name: "Save" }).click();
    await expect(cell(page, 1)).toHaveAccessibleName(new RegExp(`: ${value} km$`));
  }
  await setVisible(page, "hidden");
  await setVisible(page, "visible");
  await sleep(2500);
  expect(await saved(1)).toBe(9000);
  await expect(cell(page, 1)).toHaveAccessibleName(/: 9 km$/);
});

test("quick taps through to no entry keep the note of the day", async ({ page }) => {
  await start(page, 1);
  await api("PATCH", "/me/preferences", { show_question_marks: true });
  await api("PUT", `/habits/${seed.id}/entries/${dayKey(1)}`, { value: 2, notes: "Keep me" });
  await page.reload();
  await expect(cell(page, 1)).toHaveAccessibleName(/: done$/);
  await page.waitForLoadState("networkidle");
  await cell(page, 1).click();
  await cell(page, 1).click();
  await expect(cell(page, 1)).toHaveAccessibleName(/: no entry$/);
  await page.waitForLoadState("networkidle");
  await expect.poll(async () => {
    const day = dayKey(1);
    return (await api("GET", `/habits/${seed.id}/entries?from=${day}&to=${day}`))[0];
  }).toMatchObject({ value: -1, notes: "Keep me" });
});

const total = (page: Page) => page.getByText("total done").locator("xpath=preceding-sibling::p");

test("the charts of the habit page include a save from the Habits page that is answered last", async ({ page }) => {
  await start(page, 1);
  await page.route(/\/toggle$/, async (route) => {
    const response = await route.fetch();
    await sleep(route.request().url().includes(dayKey(3)) ? 2500 : 50);
    await route.fulfill({ response });
  });
  await cell(page, 3).click();
  await page.getByTestId("habit-row").filter({ hasText: NAME }).getByRole("link").click();
  await past(page, 1).click();
  await expect(total(page)).toHaveText("2");
  await expect(past(page, 3)).toHaveAccessibleName(/: done$/);
  await expect(past(page, 1)).toHaveAccessibleName(/: done$/);
});

test("a tap before the preferences have loaded never shows a wrong state", async ({ page }) => {
  await start(page, 1, true);
  await api("PUT", `/habits/${seed.id}/entries/${dayKey(1)}`, { value: 2 });
  await page.route(/\/me\/preferences$/, async (route) => {
    await sleep(1500);
    await route.continue();
  });
  await page.goto(`/app/habits/${seed.id}`);
  await expect(past(page, 1)).toHaveAccessibleName(/: done$/);
  await past(page, 1).click();
  await past(page, 1).click();
  const seen = new Set<string>();
  const until = Date.now() + 3000;
  while (Date.now() < until) {
    seen.add((await past(page, 1).getAttribute("aria-label"))!.split(": ")[1]!);
    await sleep(20);
  }
  expect([...seen].filter((state) => state !== "skipped")).toEqual(["done", "not done"]);
  expect([...seen].at(-1)).toBe("not done");
  expect(await saved(1)).toBe(0);
});

test("a second tap saved while the app was hidden still shows when the network is lost after it", async ({ page }) => {
  await start(page, 1);
  let calls = 0;
  await page.route(/\/api\/v1\/habits/, async (route) => {
    const call = /\/entries\//.test(route.request().url()) ? ++calls : 0;
    if (call === 0 || call > 2) return route.abort();
    const response = await route.fetch();
    if (call === 1) await sleep(1000);
    await route.fulfill({ response });
  });
  await cell(page, 1).click();
  await expect.poll(() => saved(1)).toBe(2);
  await cell(page, 1).click();
  await setVisible(page, "hidden");
  await setVisible(page, "visible");
  await expect(page.getByText("Could not save entry").first()).toBeVisible();
  await sleep(500);
  expect(await saved(1)).toBe(0);
  await expect(cell(page, 1)).toHaveAccessibleName(/: not done$/);
});

test("a habit page opened during a save shows even when the read after the save fails", async ({ page }) => {
  await start(page, 1);
  await answerSlowly(page, 600);
  let reads = 0;
  await page.route(/\/stats\/all\?/, async (route) => {
    if (reads++ > 0) return route.fulfill({ status: 502, json: {} });
    const response = await route.fetch();
    await sleep(1500);
    await route.fulfill({ response });
  });
  await cell(page, 1).click();
  await page.getByTestId("habit-row").filter({ hasText: NAME }).getByRole("link").click();
  await expect.poll(() => reads).toBeGreaterThan(1);
  await expect(past(page, 1)).toBeVisible();
});
