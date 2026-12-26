import { expect, test, type Locator, type Page } from "@playwright/test";
import { login } from "./login";

const API = "http://localhost:8210/api/v1";
const PHONE = { width: 375, height: 812 };
const YES_NO = "Cards stretching";
const MEASURED = "Cards pages";
const OLD_DAY = 240;

const seed = { token: "", yesNo: 0, measured: 0 };

test.use({ viewport: PHONE, timezoneId: "UTC" });

const dayKey = (ago: number) => new Date(Date.now() - ago * 86_400_000).toISOString().slice(0, 10);

async function api(method: string, path: string, data?: unknown) {
  const response = await fetch(`${API}${path}`, {
    method,
    headers: { authorization: `Bearer ${seed.token}`, "content-type": "application/json" },
    body: data === undefined ? undefined : JSON.stringify(data),
  });
  expect(response.ok, `${method} ${path}`).toBeTruthy();
  return response.status === 204 ? null : response.json();
}

test.beforeEach(async ({ page }) => {
  await login(page, "cards");
  seed.token = (await page.context().cookies()).find((c) => c.name === "hf_access")!.value;
  await api("PATCH", "/me/preferences", { show_question_marks: false });
  const habit = { type: 0, color: 11, freq_num: 1, freq_den: 1, target_type: 0, target_value: 0, unit: "" };
  seed.yesNo = (await api("POST", "/habits", { ...habit, name: YES_NO, description: "Ten minutes" })).id;
  seed.measured = (
    await api("POST", "/habits", { ...habit, name: MEASURED, type: 1, target_value: 20, unit: "pages" })
  ).id;
  for (const ago of [1, 2, 170, OLD_DAY]) {
    await api("PUT", `/habits/${seed.yesNo}/entries/${dayKey(ago)}`, { value: 2 });
  }
  await api("PUT", `/habits/${seed.measured}/entries/${dayKey(1)}`, { value: 20_000 });
  await api("PUT", `/habits/${seed.measured}/entries/${dayKey(2)}`, { value: 5_000 });
  await page.goto("/app");
});

test.afterEach(async () => {
  await api("PATCH", "/me/preferences", { habits_view: "table", first_weekday: 0 });
  await api("DELETE", `/habits/${seed.yesNo}`);
  await api("DELETE", `/habits/${seed.measured}`);
});

const card = (page: Page, name: string) => page.getByTestId("habit-card").filter({ hasText: name });
const row = (page: Page, name: string) => page.getByTestId("habit-row").filter({ hasText: name });
const today = (page: Page, name: string) => card(page, name).getByTestId("today-button");
const dot = (page: Page, name: string, ago: number) => card(page, name).locator(`[data-date="${dayKey(ago)}"]`);
const color = (el: Locator) => el.evaluate((node) => getComputedStyle(node).backgroundColor);
const chooser = (page: Page) => page.getByRole("dialog", { name: "Choose your habits view" });

async function entry(habit: number, ago: number) {
  const date = dayKey(ago);
  const [found] = await api("GET", `/habits/${habit}/entries?from=${date}&to=${date}`);
  return found?.value;
}

async function openCalendar(page: Page, name: string) {
  await card(page, name).getByRole("button", { name: /calendar/i }).click();
  const calendar = page.getByRole("dialog", { name });
  await expect(calendar).toBeVisible();
  return calendar;
}

async function showDay(calendar: Locator, ago: number) {
  const day = calendar.locator(`button[data-date="${dayKey(ago)}"]`);
  const now = new Date();
  const then = new Date(`${dayKey(ago)}T00:00:00Z`);
  const months = (now.getUTCFullYear() - then.getUTCFullYear()) * 12 + now.getUTCMonth() - then.getUTCMonth();
  for (let i = 0; i < months; i++) await calendar.getByRole("button", { name: "Previous month" }).click();
  await expect(day).toBeVisible();
  return day;
}

async function neverAsked(page: Page) {
  let asked = false;
  await page.route(/\/me\/preferences$/, async (route) => {
    if (route.request().method() === "PATCH") asked = true;
    const response = await route.fetch();
    const json = await response.json();
    await route.fulfill({ response, json: asked ? json : { ...json, habits_view: null } });
  });
}

test("someone who was never asked picks a view once", async ({ page }) => {
  await neverAsked(page);
  await page.reload();
  await expect(chooser(page)).toBeVisible();
  await expect(chooser(page).getByRole("button", { name: /^Table/ })).toBeVisible();
  await chooser(page).getByRole("button", { name: /^Cards/ }).click();
  await expect(chooser(page)).toHaveCount(0);
  await expect(card(page, YES_NO)).toBeVisible();
  await expect.poll(async () => (await api("GET", "/me/preferences")).habits_view).toBe("cards");

  await page.reload();
  await expect(card(page, YES_NO)).toBeVisible();
  await expect(chooser(page)).toHaveCount(0);
});

test("closing the chooser keeps the table and does not ask again", async ({ page }) => {
  await neverAsked(page);
  await page.reload();
  await expect(chooser(page)).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(chooser(page)).toHaveCount(0);
  await expect(row(page, YES_NO)).toBeVisible();
  await expect.poll(async () => (await api("GET", "/me/preferences")).habits_view).toBe("table");

  await page.reload();
  await expect(row(page, YES_NO)).toBeVisible();
  await expect(chooser(page)).toHaveCount(0);
});

test("a choice that could not be saved says so and lets the person go on", async ({ page }) => {
  await neverAsked(page);
  await page.route(/\/me\/preferences$/, (route) =>
    route.request().method() === "PATCH" ? route.abort() : route.fallback(),
  );
  await page.reload();
  await chooser(page).getByRole("button", { name: /^Cards/ }).click();
  await expect(page.getByText("Could not save", { exact: false }).first()).toBeVisible();
  await expect(chooser(page)).toHaveCount(0);
});

test("the toolbar switches between table and cards, and the choice survives a reload", async ({ page }) => {
  await expect(card(page, YES_NO)).toBeVisible();
  await expect(row(page, YES_NO)).toHaveCount(0);
  await expect(page.getByRole("combobox", { name: "Period" })).toHaveCount(0);

  await page.getByRole("button", { name: "Switch to table" }).click();
  await expect(row(page, YES_NO)).toBeVisible();
  await expect(card(page, YES_NO)).toHaveCount(0);
  await expect(page.getByTestId("date-header")).toHaveCount(7);
  await expect.poll(async () => (await api("GET", "/me/preferences")).habits_view).toBe("table");
  await page.reload();
  await expect(row(page, YES_NO)).toBeVisible();

  await page.getByRole("button", { name: "Switch to cards" }).click();
  await expect(card(page, YES_NO)).toBeVisible();
  await expect.poll(() => color(dot(page, YES_NO, 170))).toBe(await color(dot(page, YES_NO, 1)));
});

test("a card shows half a year, with number habits shaded by progress", async ({ page }) => {
  await expect(card(page, YES_NO).getByText("Ten minutes")).toBeVisible();
  await expect(card(page, YES_NO).getByRole("link", { name: YES_NO })).toHaveAttribute(
    "href",
    `/app/habits/${seed.yesNo}`,
  );
  await expect(dot(page, YES_NO, 170)).toBeAttached();
  const [done, old, empty] = [1, 170, 3].map((ago) => dot(page, YES_NO, ago));
  expect(await color(old!)).toBe(await color(done!));
  expect(await color(empty!)).not.toBe(await color(done!));

  const shades = await Promise.all([1, 2, 3].map((ago) => color(dot(page, MEASURED, ago))));
  expect(new Set(shades).size, shades.join(" | ")).toBe(3);
});

test("the Today button marks a yes/no habit in one tap", async ({ page }) => {
  const before = await color(dot(page, YES_NO, 0));
  await today(page, YES_NO).click();
  await expect.poll(() => entry(seed.yesNo, 0)).toBe(2);
  await expect(today(page, YES_NO)).toHaveAccessibleName(/: done$/);
  await expect.poll(() => color(dot(page, YES_NO, 0))).not.toBe(before);
  await expect(card(page, YES_NO).getByText("3 days")).toBeVisible();
  await expect(page.getByRole("dialog")).toHaveCount(0);
});

test("the Today button takes a number for a number habit", async ({ page }) => {
  await today(page, MEASURED).click();
  await page.getByRole("spinbutton").fill("12");
  await page.keyboard.press("Enter");
  await expect.poll(() => entry(seed.measured, 0)).toBe(12_000);
  await expect(today(page, MEASURED)).toHaveAccessibleName(/: 12 pages$/);
});

test("the calendar marks past days and refuses future ones", async ({ page }) => {
  const before = await color(dot(page, YES_NO, 3));
  const calendar = await openCalendar(page, YES_NO);
  await expect(calendar.getByRole("button", { name: "Next month" })).toBeDisabled();
  const enabled = calendar.locator("button[data-date]:enabled");
  const dates = await enabled.evaluateAll((days) => days.map((day) => (day as HTMLElement).dataset.date!));
  expect(dates.filter((date) => date > dayKey(0))).toEqual([]);

  const day = await showDay(calendar, 3);
  await day.click();
  await expect(day).toHaveAccessibleName(/: done$/);
  await expect.poll(() => entry(seed.yesNo, 3)).toBe(2);
  await page.keyboard.press("Escape");
  await expect(calendar).toHaveCount(0);
  await expect.poll(() => color(dot(page, YES_NO, 3))).not.toBe(before);
});

test("the calendar shows and changes days older than the dots", async ({ page }) => {
  const calendar = await openCalendar(page, YES_NO);
  const day = await showDay(calendar, OLD_DAY);
  await expect(day).toHaveAccessibleName(/: done$/);
  await day.click();
  await expect(day).toHaveAccessibleName(/: not done$/);
  await expect.poll(() => entry(seed.yesNo, OLD_DAY)).toBe(0);
});

test("the calendar takes numbers for a number habit", async ({ page }) => {
  const calendar = await openCalendar(page, MEASURED);
  const day = await showDay(calendar, 3);
  await day.click();
  await page.getByRole("spinbutton").fill("7.5");
  await page.keyboard.press("Enter");
  await expect(day).toHaveAccessibleName(/: 7\.5 pages$/);
  await expect.poll(() => entry(seed.measured, 3)).toBe(7_500);
  await expect(calendar).toBeVisible();
});

test("calendar weeks start on the chosen weekday", async ({ page }) => {
  for (const [first_weekday, jsDay] of [[0, 1], [6, 0]] as const) {
    await api("PATCH", "/me/preferences", { first_weekday });
    await page.reload();
    const calendar = await openCalendar(page, YES_NO);
    const boxes = await calendar.locator("[data-date]").evaluateAll((days) =>
      days.map((day) => ({ date: (day as HTMLElement).dataset.date!, x: day.getBoundingClientRect().x })),
    );
    const left = Math.min(...boxes.map((box) => box.x));
    const firstColumn = boxes.filter((box) => box.x < left + 4).map((box) => new Date(box.date).getUTCDay());
    expect(new Set(firstColumn), `first weekday ${first_weekday}`).toEqual(new Set([jsDay]));
  }
});

test("a day that could not be saved goes back and says so", async ({ page }) => {
  const calendar = await openCalendar(page, YES_NO);
  const day = await showDay(calendar, 3);
  const label = await day.getAttribute("aria-label");
  await page.route(/\/toggle$/, (route) => route.abort());
  await day.click();
  await expect(page.getByText("Could not save entry").first()).toBeVisible();
  await expect(day).toHaveAttribute("aria-label", label!);
});

test("cards stack on a phone and sit side by side on a wide screen", async ({ page }) => {
  const tops = async () => {
    const boxes = await Promise.all([0, 1].map((i) => page.getByTestId("habit-card").nth(i).boundingBox()));
    return boxes.map((box) => box!.y);
  };
  await expect(card(page, MEASURED)).toBeVisible();
  let [first, second] = await tops();
  expect(second).toBeGreaterThan(first!);
  await page.setViewportSize({ width: 1280, height: 800 });
  await expect.poll(async () => ([first, second] = await tops())[0] === second).toBe(true);
});

test("a saved choice of cards never shows the table first", async ({ page }) => {
  await page.route(/\/me\/preferences$/, async (route) => {
    await new Promise((resolve) => setTimeout(resolve, 1500));
    await route.fallback();
  });
  await page.addInitScript(() => {
    new MutationObserver(() => {
      if (document.querySelector('[data-testid="habit-row"]')) (window as any).sawTable = true;
    }).observe(document, { childList: true, subtree: true });
  });
  await page.reload();
  await expect(card(page, YES_NO)).toBeVisible();
  expect(await page.evaluate(() => (window as any).sawTable)).toBeUndefined();
});

test("switching views and periods needs no new request", async ({ page }) => {
  await api("PATCH", "/me/preferences", { habits_view: "table" });
  await page.reload();
  await expect(row(page, YES_NO)).toBeVisible();
  await page.waitForLoadState("networkidle");
  const requests: string[] = [];
  page.on("request", (request) => {
    if (request.url().includes("/habits/")) requests.push(request.url());
  });
  await page.getByRole("combobox", { name: "Period" }).click();
  await page.getByRole("option", { name: "Month" }).click();
  await expect(page.getByTestId("date-header")).toHaveCount(31);
  await page.getByRole("button", { name: "Switch to cards" }).click();
  await expect(card(page, YES_NO)).toBeVisible();
  expect(await color(dot(page, YES_NO, 170))).toBe(await color(dot(page, YES_NO, 1)));
  await page.waitForLoadState("networkidle");
  expect(requests).toEqual([]);
});

test("a tap made while the list reloads is not undone by the late answer", async ({ page }) => {
  await expect(card(page, YES_NO)).toBeVisible();
  await page.waitForLoadState("networkidle");
  let release!: () => void;
  const released = new Promise<void>((resolve) => (release = resolve));
  let fetched!: () => void;
  const answered = new Promise<void>((resolve) => (fetched = resolve));
  await page.route(
    /\/habits\/overview/,
    async (route) => {
      const response = await route.fetch();
      fetched();
      await released;
      await route.fulfill({ response });
    },
    { times: 1 },
  );
  await page.getByRole("button", { name: "Sort" }).click();
  await page.getByRole("menuitemcheckbox", { name: "By name" }).click();
  await answered;
  await today(page, YES_NO).click();
  await expect.poll(() => entry(seed.yesNo, 0)).toBe(2);
  release();
  await page.waitForLoadState("networkidle");
  await expect(today(page, YES_NO)).toHaveAccessibleName(/: done$/);
});

test("Today shows a check to tap, and says when a day was marked not done", async ({ page }) => {
  const icon = (name: string) => today(page, YES_NO).locator(`[class*="${name}"]`);
  await expect(icon("lucide:check").or(icon("lucide-check"))).toBeVisible();
  await today(page, YES_NO).click();
  await expect(today(page, YES_NO)).toHaveAccessibleName(/: done$/);
  await today(page, YES_NO).click();
  await expect(today(page, YES_NO)).toHaveAccessibleName(/: not done$/);
  await expect(icon("lucide:x").or(icon("lucide-x"))).toBeVisible();
});

test("the calendar names days that cannot be tapped", async ({ page }) => {
  const calendar = await openCalendar(page, YES_NO);
  const names = await calendar.locator("button[data-date]").evaluateAll((days) =>
    days.map((day) => ({ date: (day as HTMLElement).dataset.date!, name: day.getAttribute("aria-label") ?? "" })),
  );
  for (const { date, name } of names) expect(name).toContain(`${YES_NO}, ${date}`);
});

test("the next person to sign in is asked again", async ({ page }) => {
  await page.getByRole("button", { name: "Switch to table" }).click();
  await expect(row(page, YES_NO)).toBeVisible();
  await page.evaluate(() => (window as any).useNuxtApp().$pinia._s.get("auth").logout());
  await expect(page.getByText("Sign in to HabitFlow")).toBeVisible();
  await neverAsked(page);
  await page.getByRole("button", { name: /Dev login/ }).click();
  await expect(chooser(page)).toBeVisible();
});

test("days marked quickly one after another all stay marked", async ({ page }) => {
  let calls = 0;
  await page.route(/\/toggle$/, async (route) => {
    const wait = calls++ === 0 ? 1200 : 100;
    const response = await route.fetch();
    await new Promise((resolve) => setTimeout(resolve, wait));
    await route.fulfill({ response });
  });
  const calendar = await openCalendar(page, YES_NO);
  await calendar.getByRole("button", { name: "Previous month" }).click();
  const days = calendar.locator("button[data-date]");
  const picked = await days.evaluateAll((all) =>
    all.filter((day) => / no entry$/.test(day.getAttribute("aria-label")!)).slice(0, 3).map((day) => (day as HTMLElement).dataset.date!),
  );
  await page.evaluate((dates) => {
    const lost: string[] = ((window as any).lostMarks = []);
    const marked = new Set<string>();
    new MutationObserver(() => {
      for (const date of dates) {
        const label = document.querySelector(`[role=dialog] button[data-date="${date}"]`)?.getAttribute("aria-label") ?? "";
        if (/: done$/.test(label)) marked.add(date);
        else if (marked.has(date)) lost.push(label);
      }
    }).observe(document.body, { subtree: true, childList: true, attributes: true });
  }, picked);
  for (const date of picked) await calendar.locator(`button[data-date="${date}"]`).click();
  await expect.poll(async () => {
    const saved = await api("GET", `/habits/${seed.yesNo}/entries?from=${picked[0]}&to=${picked[2]}`);
    return saved.filter((e: { value: number }) => e.value === 2).length;
  }).toBe(3);
  await page.waitForTimeout(1500);
  for (const date of picked) {
    await expect(calendar.locator(`button[data-date="${date}"]`)).toHaveAccessibleName(/: done$/);
  }
  expect(await page.evaluate(() => (window as any).lostMarks)).toEqual([]);
});

test("older days that load late do not bring back a day cleared meanwhile", async ({ page }) => {
  let release!: () => void;
  const released = new Promise<void>((resolve) => (release = resolve));
  let fetched!: () => void;
  const answered = new Promise<void>((resolve) => (fetched = resolve));
  await page.route(/\/habits\/\d+\/entries\?/, async (route) => {
    const response = await route.fetch();
    fetched();
    await released;
    await route.fulfill({ response });
  });
  await showDay(await openCalendar(page, YES_NO), OLD_DAY);
  await answered;
  await api("DELETE", `/habits/${seed.yesNo}/entries/${dayKey(OLD_DAY)}`);
  await page.keyboard.press("Escape");
  await today(page, YES_NO).click();
  await expect.poll(() => entry(seed.yesNo, 0)).toBe(2);
  await expect(card(page, YES_NO).getByText("3 days")).toBeVisible();
  release();
  await page.waitForLoadState("networkidle");
  const day = await showDay(await openCalendar(page, YES_NO), OLD_DAY);
  await expect(day).toHaveAccessibleName(/: no entry$/);
});

test("a very late answer with older days does not bring back a day cleared since", async ({ page }) => {
  let release!: () => void;
  const released = new Promise<void>((resolve) => (release = resolve));
  let fetched!: () => void;
  const answered = new Promise<void>((resolve) => (fetched = resolve));
  await page.route(/\/habits\/\d+\/entries\?/, async (route) => {
    const response = await route.fetch();
    fetched();
    await released;
    await route.fulfill({ response });
  }, { times: 1 });
  await showDay(await openCalendar(page, YES_NO), OLD_DAY);
  await answered;
  await page.keyboard.press("Escape");
  await today(page, YES_NO).click();
  await expect(card(page, YES_NO).getByText("3 days")).toBeVisible();
  await (await showDay(await openCalendar(page, YES_NO), OLD_DAY)).click();
  await expect.poll(() => entry(seed.yesNo, OLD_DAY)).toBe(0);
  await page.keyboard.press("Escape");
  const reloaded = page.waitForResponse(/\/habits\/overview/);
  await page.getByRole("button", { name: "Sort" }).click();
  await page.getByRole("menuitemcheckbox", { name: "By name" }).click();
  await reloaded;
  release();
  await page.waitForLoadState("networkidle");
  const day = await showDay(await openCalendar(page, YES_NO), OLD_DAY);
  await expect(day).toHaveAccessibleName(/: not done$/);
});

test("going forward to this month keeps the keyboard in the calendar", async ({ page }) => {
  const calendar = await openCalendar(page, YES_NO);
  await calendar.getByRole("button", { name: "Previous month" }).press("Enter");
  const next = calendar.getByRole("button", { name: "Next month" });
  await next.press("Enter");
  await expect(next).toBeDisabled();
  await expect(next).toBeFocused();
  await next.press("Enter");
  await expect(calendar.locator(`button[data-date="${dayKey(0)}"]`)).toBeVisible();
});

test("coming back from a habit lands on the same card", async ({ page }) => {
  await page.setViewportSize({ width: 375, height: 420 });
  const link = card(page, MEASURED).getByRole("link");
  const list = page.locator('[id^="dashboard-panel-"] [data-slot="body"]');
  await expect(link).toBeVisible();
  await list.evaluate((el) => el.scrollTo({ top: 60 }));
  await link.hover();
  const before = await list.evaluate((el) => el.scrollTop);
  expect(before).toBeGreaterThan(0);
  await link.click();
  await expect(page.getByText("Best streaks")).toBeVisible();
  await page.goBack();
  await expect(card(page, MEASURED)).toBeVisible();
  await expect.poll(() => list.evaluate((el) => el.scrollTop)).toBe(before);
});

test("older days asked for before midnight leave no gap after it", async ({ page }) => {
  await api("PUT", `/habits/${seed.yesNo}/entries/${dayKey(181)}`, { value: 2 });
  await page.clock.install({ time: new Date(`${dayKey(0)}T23:59:30Z`) });
  await page.reload();
  await expect(card(page, YES_NO)).toBeVisible();
  await page.waitForLoadState("networkidle");
  let release!: () => void;
  const released = new Promise<void>((resolve) => (release = resolve));
  await page.route(/\/entries\?/, async (route) => {
    const response = await route.fetch();
    await released;
    await route.fulfill({ response });
  }, { times: 1 });
  const asked = page.waitForRequest(/\/entries\?/);
  const calendar = await openCalendar(page, YES_NO);
  const day = await showDay(calendar, 181);
  await calendar.getByRole("button", { name: "Previous month" }).click();
  await asked;
  await calendar.getByRole("button", { name: "Next month" }).click();
  const reloaded = page.waitForResponse(/\/habits\/overview/);
  await page.clock.fastForward(60_000);
  await page.evaluate(() => document.dispatchEvent(new Event("visibilitychange")));
  await reloaded;
  await page.waitForTimeout(300);
  release();
  await expect(day).toHaveAccessibleName(/: done$/);
});
