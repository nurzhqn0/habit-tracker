import { expect, test, type Page } from "@playwright/test";
import { PALETTE } from "../app/composables/usePalette";
import { login } from "./login";

const API = "http://localhost:8210/api/v1";
const CORS = { "access-control-allow-origin": "http://localhost:3210" };
const VIEWPORTS = [
  { width: 375, height: 812 },
  { width: 1280, height: 800 },
];
const BOB = { id: 9999, first_name: "Bob", username: "bob", photo_url: "", since: "2026-01-01T00:00:00" };

const LONG_ROOM = `Screens room ${"unbroken".repeat(8)}`;

const seed = { token: "", me: 0, yesNo: 0, measured: 0, room: 0, roomHabit: 0 };

test.use({ timezoneId: "UTC" });

async function api(method: string, path: string, data?: unknown) {
  const response = await fetch(`${API}${path}`, {
    method,
    headers: { authorization: `Bearer ${seed.token}`, "content-type": "application/json" },
    body: data === undefined ? undefined : JSON.stringify(data),
  });
  expect(response.ok, `${method} ${path}`).toBeTruthy();
  return response.status === 204 ? null : response.json();
}

test.beforeAll(async ({ browser }) => {
  const page = await browser.newPage();
  await login(page);
  seed.token = (await page.context().cookies()).find((c) => c.name === "hf_access")!.value;
  await page.close();

  seed.me = (await api("GET", "/me")).id;
  const habit = { type: 0, color: 11, freq_num: 1, freq_den: 1, target_type: 0, target_value: 0, unit: "" };
  seed.yesNo = (await api("POST", "/habits", { ...habit, name: "Screens yes or no", question: "Done today?" })).id;
  seed.measured = (
    await api("POST", "/habits", { ...habit, name: "Screens pages", type: 1, target_value: 20, unit: "pages" })
  ).id;
  for (const [ago, pages] of [[0, 25], [1, 10], [2, 30]] as const) {
    const date = new Date(Date.now() - ago * 86_400_000).toISOString().slice(0, 10);
    await api("PUT", `/habits/${seed.yesNo}/entries/${date}`, { value: 2 });
    await api("PUT", `/habits/${seed.measured}/entries/${date}`, { value: pages * 1000 });
  }
  seed.room = (await api("POST", "/rooms", { name: LONG_ROOM, description: "Seeded for screen checks" })).id;
  seed.roomHabit = (await api("POST", `/rooms/${seed.room}/habits`, { ...habit, name: "Screens room habit" })).id;
});

test.afterAll(async () => {
  await api("DELETE", `/rooms/${seed.room}`);
  await api("DELETE", `/habits/${seed.yesNo}`);
  await api("DELETE", `/habits/${seed.measured}`);
});

async function mockFriend(page: Page) {
  const habit = {
    id: 1, uuid: "u-1", name: "Pages", question: "", description: "", type: 0, color: 11, position: 0,
    freq_num: 1, freq_den: 1, reminder_hour: null, reminder_min: null, reminder_days: 127,
    target_type: 0, target_value: 0, unit: "", created_at: "2026-01-01T00:00:00",
  };
  const week = [false, false, false, true, true, true, true];
  const responses: [RegExp, unknown][] = [
    [/\/api\/v1\/friends$/, [BOB]],
    [/\/api\/v1\/friends\/9999$/, {
      ...BOB,
      friend_count: 1,
      summary: { habits: 1, best_streak: 4, today_percent: 100 },
      shared_habits: [{
        id: 1, name: "Pages", color: 11, score: 0.5, streak: 4,
        last7: week.map((done) => (done ? 2 : -1)), last7_done: week, last7_skipped: week.map(() => false),
      }],
    }],
    [/\/api\/v1\/friends\/9999\/shares$/, []],
    [/\/api\/v1\/friends\/9999\/habits\/1$/, habit],
    [/\/api\/v1\/friends\/9999\/habits\/1\/stats\/all/, {
      overview: { score_today: 0.5, score_month_diff: 0, score_year_diff: 0.2, total_count: 4, streak: 4 },
      scores: [],
      history: { today: "2026-06-10", first_weekday: 0, target_value: 0, target_type: 0, type: 0, entries: {} },
      bar: [],
      weekdays: [0, 1, 2, 3, 4, 5, 6].map((weekday) => ({ weekday, value: 0 })),
      frequency: [],
      streaks: [],
      target: [],
      notes: [],
    }],
  ];
  for (const [url, json] of responses) {
    await page.route(url, (route) =>
      route.request().method() === "GET" ? route.fulfill({ json, headers: CORS }) : route.continue(),
    );
  }
}

interface Screen {
  name: string;
  path: () => string;
  ready: (page: Page) => ReturnType<Page["locator"]>;
  open?: (page: Page) => Promise<void>;
  gridScrollsSideways?: boolean;
  centered?: boolean;
}

const stats = (page: Page) => page.getByText("Best streaks");
const tab = (name: string) => (page: Page) => page.getByRole("tab", { name }).click();
const room = () => `/app/rooms/${seed.room}`;
const invalid = (page: Page) => page.getByText("Invite link is invalid or expired");

const SCREENS: Screen[] = [
  { name: "habits", path: () => "/app", ready: (p) => p.getByTestId("habit-row").filter({ hasText: "Screens pages" }) },
  {
    name: "create habit",
    path: () => "/app",
    open: (p) => p.getByRole("button", { name: "New habit" }).click(),
    ready: (p) => p.getByPlaceholder("e.g. Meditate"),
  },
  { name: "yes/no habit", path: () => `/app/habits/${seed.yesNo}`, ready: stats },
  { name: "measurable habit", path: () => `/app/habits/${seed.measured}`, ready: stats },
  { name: "rooms", path: () => "/app/rooms", ready: (p) => p.getByRole("link", { name: /Screens room/ }) },
  { name: "room habits", path: room, ready: (p) => p.getByTestId("room-habit-row") },
  { name: "room leaderboard", path: room, open: tab("Leaderboard"), ready: (p) => p.getByText("(you)") },
  { name: "room feed", path: room, open: tab("Feed"), ready: (p) => p.getByText(/added room habit/) },
  { name: "room members", path: room, open: tab("Members"), ready: (p) => p.getByRole("tabpanel").getByText("@testuser") },
  {
    name: "room invite",
    path: room,
    open: (p) => p.getByRole("button", { name: "Invite" }).click(),
    ready: (p) => p.getByText(/Invite by Telegram username/),
  },
  {
    name: "room member",
    path: () => `${room()}/members/${seed.me}`,
    ready: (p) => p.getByTestId("member-habit-row"),
    gridScrollsSideways: true,
  },
  { name: "member habit", path: () => `${room()}/members/${seed.me}/habits/${seed.roomHabit}`, ready: stats },
  { name: "profile", path: () => "/app/profile", ready: (p) => p.getByTestId("friend-row") },
  { name: "friend", path: () => "/app/friends/9999", ready: (p) => p.getByTestId("shared-habit-row") },
  { name: "friend habit", path: () => "/app/friends/9999/habits/1", ready: stats },
  { name: "settings", path: () => "/app/settings", ready: (p) => p.getByText("Appearance & tracking") },
  { name: "admin users", path: () => "/app/admin", ready: (p) => p.getByRole("tabpanel").getByText("@testuser") },
  {
    name: "admin rooms",
    path: () => "/app/admin",
    open: tab("Rooms"),
    ready: (p) => p.getByRole("tabpanel").getByText("Screens room"),
  },
  {
    name: "admin user",
    path: () => `/app/admin/users/${seed.me}`,
    ready: (p) => p.getByRole("link", { name: /Screens pages/ }),
    gridScrollsSideways: true,
  },
  { name: "admin room", path: () => `/app/admin/rooms/${seed.room}`, ready: (p) => p.getByText("Screens room habit") },
  { name: "invalid room join", path: () => "/app/rooms/join/nope", ready: invalid, centered: true },
  { name: "invalid friend join", path: () => "/app/friends/join/nope", ready: invalid, centered: true },
];

async function settle(page: Page) {
  await page.waitForFunction(
    () =>
      (window as { useNuxtApp?: () => { isHydrating?: boolean } }).useNuxtApp?.().isHydrating === false,
  );
  await page.waitForLoadState("networkidle");
}

/** What is wrong with the screen as it stands. Contrast covers buttons, links and
 *  tabs, and skips two things that predate this check: text or fill in a user-picked habit color, and the
 *  deliberately faint day cells that have no value or an unmet target. */
function audit(page: Page, gridScrollsSideways: boolean) {
  return page.evaluate(
    ({ palette, gridScrollsSideways }) => {
      const problems: string[] = [];
      const attributes = ["placeholder", "title", "aria-label"].flatMap((name) =>
        [...document.querySelectorAll(`[${name}]`)].map((el) => el.getAttribute(name)),
      );
      const text = [document.title, document.body.innerText, ...attributes].join("\n");
      for (const [snippet] of text.matchAll(/.{0,30}[—–].{0,30}/g)) problems.push(`dash: ${snippet}`);

      const scrollers = [document.documentElement];
      if (!gridScrollsSideways) {
        scrollers.push(...document.querySelectorAll<HTMLElement>('[id^="dashboard-panel-"] [data-slot="body"]'));
      }
      scrollers.push(...document.querySelectorAll<HTMLElement>('[role="tablist"]'));
      for (const el of scrollers) {
        const extra = el.scrollWidth - el.clientWidth;
        if (extra > 1) problems.push(`overflow: ${el.getAttribute("role") ?? el.tagName} by ${extra}px`);
      }

      for (const el of document.querySelectorAll("body *")) {
        if (el instanceof HTMLUnknownElement) problems.push(`unknown element: <${el.localName}>`);
      }

      const habitColors = palette.map((hex) => {
        const [r, g, b] = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16));
        return `rgb(${r}, ${g}, ${b})`;
      });
      const usesHabitColor = (el: HTMLElement | null): boolean =>
        !!el &&
        (habitColors.some((c) => `${el.style.color} ${el.style.backgroundColor}`.includes(c)) ||
          usesHabitColor(el.parentElement));

      const context = Object.assign(document.createElement("canvas"), { width: 1, height: 1 }).getContext("2d", {
        willReadFrequently: true,
      })!;
      const paint = (color: string) => {
        context.fillStyle = color;
        context.fillRect(0, 0, 1, 1);
      };
      const luminance = () => {
        const [r, g, b] = [...context.getImageData(0, 0, 1, 1).data].map((v) => {
          const c = v / 255;
          return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
        });
        return 0.2126 * r! + 0.7152 * g! + 0.0722 * b!;
      };

      const controls = 'button:not(:disabled), a[href], [role="tab"]:not(:disabled)';
      for (const control of document.querySelectorAll<HTMLElement>(controls)) {
        if (control.matches('button[aria-label^="20"], button.tabular-nums.text-dimmed')) continue;
        const walker = document.createTreeWalker(control, NodeFilter.SHOW_TEXT);
        while (walker.nextNode()) {
          const label = walker.currentNode.textContent!.trim();
          const el = walker.currentNode.parentElement!;
          if (!label || el.offsetWidth <= 1 || !el.checkVisibility({ checkOpacity: true, checkVisibilityCSS: true })) {
            continue;
          }
          if (usesHabitColor(el)) continue;

          const chain: Element[] = [];
          for (let node: Element | null = el; node; node = node.parentElement) chain.unshift(node);
          let opacity = 1;
          paint("#fff");
          for (const node of chain) {
            const style = getComputedStyle(node);
            opacity *= Number(style.opacity);
            paint(style.backgroundColor);
            const before = getComputedStyle(node, "::before");
            if (before.content !== "none" && before.position === "absolute") paint(before.backgroundColor);
          }
          const background = luminance();
          context.globalAlpha = opacity;
          paint(getComputedStyle(el).color);
          context.globalAlpha = 1;
          const foreground = luminance();
          const ratio = (Math.max(background, foreground) + 0.05) / (Math.min(background, foreground) + 0.05);
          if (ratio < 4.5) problems.push(`contrast ${ratio.toFixed(2)}: ${label}`);
        }
      }
      return [...new Set(problems)];
    },
    { palette: [...PALETTE], gridScrollsSideways },
  );
}

async function offCenter(page: Page) {
  const sidebar = page.locator('[id^="dashboard-sidebar-"]');
  const left = (await sidebar.isVisible()) ? (await sidebar.boundingBox())!.width : 0;
  const message = (await invalid(page).boundingBox())!;
  const panelCenter = (left + page.viewportSize()!.width) / 2;
  return Math.abs(message.x + message.width / 2 - panelCenter);
}

for (const viewport of VIEWPORTS) {
  test(`every screen at ${viewport.width}x${viewport.height} has no dashes, overflow, missing components or faint controls`, async ({ page }) => {
    test.setTimeout(180_000);
    await page.setViewportSize(viewport);
    const errors: string[] = [];
    page.on("pageerror", (error) => errors.push(`pageerror: ${error.message}`));
    const check = async (name: string, gridScrollsSideways = false) => {
      expect.soft([...(await audit(page, gridScrollsSideways)), ...errors.splice(0)], name).toEqual([]);
    };

    await page.goto("/app");
    await expect(page.getByText("Sign in to HabitFlow")).toBeVisible();
    await settle(page);
    await check("logged out");
    await expect(page.getByRole("button", { name: "New habit" })).toHaveCount(0);

    await mockFriend(page);
    await login(page);
    for (const screen of SCREENS) {
      await test.step(screen.name, async () => {
        await page.goto(screen.path());
        await settle(page);
        await screen.open?.(page);
        await expect(screen.ready(page).first(), screen.name).toBeVisible();
        await settle(page);
        await page.mouse.move(0, 0);
        await page.waitForTimeout(400);
        await check(screen.name, screen.gridScrollsSideways);
        if (screen.centered) expect.soft(await offCenter(page), `${screen.name} off center`).toBeLessThanOrEqual(2);
      });
    }
  });
}

test("a failed habits load offers a retry, not the empty state", async ({ page }) => {
  await login(page);
  await page.route(/\/habits\/overview/, (route) => route.fulfill({ status: 500, headers: CORS, json: {} }));
  await page.goto("/app");
  const retry = page.getByRole("button", { name: "Try again" });
  await expect(retry).toBeVisible();
  await expect(page.getByText("No habits yet")).toHaveCount(0);
  await page.unroute(/\/habits\/overview/);
  await settle(page);
  await retry.click();
  await expect(page.getByTestId("habit-row").filter({ hasText: "Screens pages" })).toBeVisible();
});

test("cancel closes the delete habit dialog and keeps the habit", async ({ page }) => {
  await login(page);
  await page.goto(`/app/habits/${seed.yesNo}`);
  await expect(stats(page)).toBeVisible();
  await settle(page);
  await page.getByRole("button", { name: "Delete" }).click();
  const dialog = page.getByRole("dialog");
  await dialog.getByRole("button", { name: "Cancel" }).click();
  await expect(dialog).toHaveCount(0);
  await api("GET", `/habits/${seed.yesNo}`);
});

function gridProblems(page: Page) {
  return page.evaluate(() => {
    const center = (box: DOMRect) => box.x + box.width / 2;
    const headers = [...document.querySelectorAll('[data-testid="date-header"]')];
    const columns = headers.map((el) => center(el.getBoundingClientRect()));
    const problems: string[] = [];
    for (const row of document.querySelectorAll('[data-testid="grid-cells"]')) {
      [...row.children].forEach((cell, i) => {
        const box = cell.getBoundingClientRect();
        const off = Math.abs(center(box) - columns[i]!);
        if (off > 1) problems.push(`column ${i}: off by ${Math.round(off)}px`);
        const range = document.createRange();
        range.selectNodeContents(cell);
        const text = range.getBoundingClientRect();
        if (text.left < box.left - 0.5 || text.right > box.right + 0.5) {
          problems.push(`column ${i}: "${cell.textContent!.trim()}" overflows by ${Math.round(text.width - box.width)}px`);
        }
      });
    }
    return problems;
  });
}

test("large measured values stay under their date columns", async ({ page }) => {
  const habit = { type: 1, color: 11, freq_num: 1, freq_den: 1, target_type: 0, target_value: 20, unit: "pages" };
  const { id } = await api("POST", "/habits", { ...habit, name: "Screens big numbers" });
  try {
    for (const [ago, value] of [2519, 12500, 1234.5, 99.95, 12500000].entries()) {
      const date = new Date(Date.now() - ago * 86_400_000).toISOString().slice(0, 10);
      await api("PUT", `/habits/${id}/entries/${date}`, { value: value * 1000 });
    }
    await login(page);
    const row = page.getByTestId("grid-cells").filter({ hasText: "2519" });
    for (const [period, days] of [["Week", 7], ["Month", 31]] as const) {
      await page.getByRole("combobox", { name: "Period" }).click();
      await page.getByRole("option", { name: period }).click();
      await expect(page.getByTestId("date-header")).toHaveCount(days);
      await expect(row.getByRole("button")).toHaveCount(days);
      await expect.poll(() => gridProblems(page), period).toEqual([]);
    }

    const shown = (await row.getByRole("button").allInnerTexts()).slice(0, 5);
    expect(shown).toEqual(["2519", "12500", "1.23K", "99.95", "12.5M"]);
    await expect(row.getByTitle("1234.5", { exact: true })).toHaveText("1.23K");
    await expect(row.getByTitle("2519", { exact: true })).toHaveCount(0);
    await row.getByTitle("12500000", { exact: true }).click();
    await expect(page.getByRole("spinbutton")).toHaveValue("12500000");
  } finally {
    await api("DELETE", `/habits/${id}`);
  }
});

test("a user without a photo sees initials after a full page load, not a broken image", async ({ page }) => {
  await login(page);
  // The photo has to 404 before the app hydrates, as it does on a real connection.
  await page.route("**/api/v1/avatars/*", (route) => route.fulfill({ status: 404 }));
  await page.route("**/_nuxt/*.js", async (route) => {
    await new Promise((resolve) => setTimeout(resolve, 1000));
    await route.continue();
  });
  await page.goto("/app/profile");
  await settle(page);

  for (const area of ["panel", "sidebar"]) {
    const region = page.locator(`[id^="dashboard-${area}-"]`);
    await expect.soft(region.getByText("TU", { exact: true }), area).toBeVisible();
    const broken = await region
      .locator("img")
      .evaluateAll((images) => (images as HTMLImageElement[]).filter((i) => i.complete && !i.naturalWidth).length);
    expect.soft(broken, area).toBe(0);
  }
});
