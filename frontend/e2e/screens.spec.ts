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
const CAROL = { user_id: 9998, first_name: "Carol", username: "carol", photo_url: null, role: "member", joined_at: BOB.since };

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
  /** A state the seeded backend cannot give, or a request that must not reach it. Held for this screen only. */
  mock?: [RegExp, Parameters<Page["route"]>[1]];
  gridScrollsSideways?: boolean;
  centered?: boolean;
  /** Left under the pointer while the screen is measured. */
  hover?: (page: Page) => ReturnType<Page["locator"]>;
}

const stats = (page: Page) => page.getByText("Best streaks");
const tab = (name: string) => (page: Page) => page.getByRole("tab", { name }).click();
const room = () => `/app/rooms/${seed.room}`;
const invalid = (page: Page) => page.getByText("Invite link is invalid or expired");

async function customFrequency(page: Page) {
  await page.getByRole("dialog").getByRole("combobox").first().click();
  await page.getByRole("option", { name: "Custom…" }).click();
}

/** The invite is mocked, so no message goes out. */
const inviteResults = ["not_linked", "not_registered", "already_member", "sent"].map(
  (status): Screen => ({
    name: `room invite ${status}`,
    path: room,
    mock: [
      /\/rooms\/\d+\/invite$/,
      (route) => route.fulfill({ json: { status, username: "bob", link: "" }, headers: CORS }),
    ],
    open: async (p) => {
      await p.getByRole("button", { name: "Invite" }).click();
      await p.getByPlaceholder("@username").fill("bob");
      await p.getByRole("button", { name: "Send", exact: true }).click();
    },
    ready: (p) => p.getByRole("dialog").getByText(/@bob /),
  }),
);

const habitsView = (view: "cards" | null): Screen["mock"] => [
  /\/api\/v1\/me\/preferences$/,
  async (route) => {
    const response = await route.fetch();
    await route.fulfill({ response, json: { ...(await response.json()), habits_view: view } });
  },
];
const habitCard = (page: Page) => page.getByTestId("habit-card").filter({ hasText: "Screens pages" });

const SCREENS: Screen[] = [
  { name: "habits", path: () => "/app", ready: (p) => p.getByTestId("habit-row").filter({ hasText: "Screens pages" }) },
  { name: "habit cards", path: () => "/app", mock: habitsView("cards"), ready: habitCard },
  {
    name: "habit calendar",
    path: () => "/app",
    mock: habitsView("cards"),
    open: (p) => habitCard(p).getByRole("button", { name: /calendar/i }).click(),
    ready: (p) => p.getByRole("dialog", { name: "Screens pages" }),
  },
  {
    name: "habits view chooser",
    path: () => "/app",
    mock: habitsView(null),
    ready: (p) => p.getByRole("dialog", { name: "Choose your habits view" }),
  },
  {
    name: "create habit",
    path: () => "/app",
    open: (p) => p.getByRole("button", { name: "New habit" }).click(),
    ready: (p) => p.getByPlaceholder("e.g. Meditate"),
  },
  {
    name: "create habit, custom frequency",
    path: () => "/app",
    open: async (p) => {
      await p.getByRole("button", { name: "New habit" }).click();
      await customFrequency(p);
    },
    ready: (p) => p.getByRole("dialog").getByText("times per"),
  },
  {
    name: "hovered number below target",
    path: () => "/app",
    ready: (p) => p.getByTestId("habit-row").filter({ hasText: "Screens pages" }),
    hover: (p) => p.getByRole("button", { name: /^Screens pages, .*: 10 pages$/ }),
  },
  {
    name: "number popover on a day with a value",
    path: () => "/app",
    open: (p) => p.getByRole("button", { name: /^Screens pages, .*: 25 pages$/ }).click(),
    ready: (p) => p.getByRole("button", { name: "Save" }),
  },
  {
    name: "habit reminder",
    path: () => `/app/habits/${seed.yesNo}`,
    open: async (p) => {
      await p.getByRole("button", { name: "Edit" }).click();
      await p.getByRole("dialog").getByRole("switch").first().click();
    },
    ready: (p) => p.getByRole("dialog").locator('input[type="time"]'),
  },
  { name: "yes/no habit", path: () => `/app/habits/${seed.yesNo}`, ready: stats },
  { name: "measurable habit", path: () => `/app/habits/${seed.measured}`, ready: stats },
  {
    name: "habit value dialog on a day with a value",
    path: () => `/app/habits/${seed.measured}`,
    open: (p) => p.locator(`button[title="${dayKey(0)}"]`).click(),
    ready: (p) => p.getByRole("dialog").getByRole("button", { name: "Save" }),
  },
  { name: "rooms", path: () => "/app/rooms", ready: (p) => p.getByRole("link", { name: /Screens room/ }) },
  { name: "room habits", path: room, ready: (p) => p.getByTestId("room-habit-row") },
  {
    name: "room habit form, custom frequency and reminder",
    path: room,
    open: async (p) => {
      await p.getByRole("button", { name: "Add room habit" }).first().click();
      await customFrequency(p);
      await p.getByRole("dialog").getByRole("switch").first().click();
    },
    ready: (p) => p.getByRole("dialog").locator('input[type="time"]'),
  },
  { name: "room leaderboard", path: room, open: tab("Leaderboard"), ready: (p) => p.getByText("(you)") },
  { name: "room feed", path: room, open: tab("Feed"), ready: (p) => p.getByText(/added room habit/) },
  {
    name: "room members",
    path: room,
    open: tab("Members"),
    ready: (p) => p.getByRole("tabpanel").getByText("@testuser"),
    hover: (p) => p.getByRole("tabpanel").getByText("@testuser"),
  },
  {
    name: "room invite",
    path: room,
    open: (p) => p.getByRole("button", { name: "Invite" }).click(),
    ready: (p) => p.getByText(/Invite by Telegram username/),
  },
  ...inviteResults,
  {
    name: "transfer ownership dialog",
    path: room,
    mock: [
      /\/rooms\/\d+\/members$/,
      async (route) => {
        const response = await route.fetch();
        await route.fulfill({ response, json: [...(await response.json()), CAROL] });
      },
    ],
    open: async (p) => {
      await tab("Members")(p);
      await p.getByRole("button", { name: "Member menu" }).click();
      await p.getByRole("menuitem", { name: "Transfer ownership" }).click();
    },
    ready: (p) => p.getByRole("dialog").getByRole("button", { name: "Transfer ownership" }),
  },
  {
    name: "room member",
    path: () => `${room()}/members/${seed.me}`,
    ready: (p) => p.getByTestId("member-habit-row"),
    gridScrollsSideways: true,
  },
  { name: "member habit", path: () => `${room()}/members/${seed.me}/habits/${seed.roomHabit}`, ready: stats },
  { name: "profile", path: () => "/app/profile", ready: (p) => p.getByTestId("friend-row") },
  {
    name: "reset invite link dialog",
    path: () => "/app/profile",
    open: (p) => p.getByRole("button", { name: "Reset invite link" }).click(),
    ready: (p) => p.getByRole("dialog").getByRole("button", { name: "Reset link", exact: true }),
  },
  {
    name: "friend invite",
    path: () => "/app/friends/join/good",
    mock: [
      /\/friends\/invite\/good$/,
      (route) =>
        route.fulfill({ json: { ...BOB, is_self: false, already_friends: false }, headers: CORS }),
    ],
    ready: (p) => p.getByRole("button", { name: "Add friend" }),
  },
  { name: "not a friend", path: () => "/app/friends/8888", ready: (p) => p.getByText("You are not friends with this user") },
  { name: "friend", path: () => "/app/friends/9999", ready: (p) => p.getByTestId("shared-habit-row") },
  { name: "friend habit", path: () => "/app/friends/9999/habits/1", ready: stats },
  { name: "settings", path: () => "/app/settings", ready: (p) => p.getByText("Appearance & tracking") },
  {
    name: "settings with the bot linked",
    path: () => "/app/settings",
    mock: [
      /\/api\/v1\/me$/,
      async (route) => {
        const response = await route.fetch();
        await route.fulfill({ response, json: { ...(await response.json()), bot_linked: true } });
      },
    ],
    ready: (p) => p.getByText("The bot can send you reminders"),
  },
  {
    name: "admin users",
    path: () => "/app/admin",
    ready: (p) => p.getByRole("tabpanel").getByText("@testuser"),
    hover: (p) => p.getByRole("tabpanel").getByText("@testuser"),
  },
  {
    name: "admin rooms",
    path: () => "/app/admin",
    open: tab("Rooms"),
    ready: (p) => p.getByRole("tabpanel").getByText("Screens room"),
    hover: (p) => p.getByRole("tabpanel").getByText("Screens room"),
  },
  {
    name: "admin user",
    path: () => `/app/admin/users/${seed.me}`,
    ready: (p) => p.getByRole("link", { name: /Screens pages/ }),
    gridScrollsSideways: true,
  },
  {
    name: "admin room",
    path: () => `/app/admin/rooms/${seed.room}`,
    ready: (p) => p.getByText("Screens room habit"),
    hover: (p) => p.getByText("Screens room habit"),
  },
  { name: "invalid room join", path: () => "/app/rooms/join/nope", ready: invalid, centered: true },
  { name: "invalid friend join", path: () => "/app/friends/join/nope", ready: invalid, centered: true },
  { name: "not found", path: () => "/nope", ready: (p) => p.getByRole("heading", { name: "Page not found" }) },
];

async function settle(page: Page) {
  await page.waitForFunction(
    () =>
      (window as { useNuxtApp?: () => { isHydrating?: boolean } }).useNuxtApp?.().isHydrating === false,
  );
  await page.waitForLoadState("networkidle");
}

/** Visible text, SVG text, field values and placeholders included, that is under 11px or under 4.5:1.
 *  Text in disabled controls is exempt from contrast. */
function textProblems(page: Page) {
  return page.evaluate(() => {
    const context = Object.assign(document.createElement("canvas"), { width: 1, height: 1 }).getContext("2d", {
      willReadFrequently: true,
    })!;
    // Colors are premultiplied [r, g, b, a], so layers and group opacity compose exactly.
    const rgba = (color: string) => {
      context.clearRect(0, 0, 1, 1);
      context.fillStyle = color;
      context.fillRect(0, 0, 1, 1);
      const [r, g, b, a] = [...context.getImageData(0, 0, 1, 1).data].map((v) => v / 255);
      return [r! * a!, g! * a!, b! * a!, a!];
    };
    const over = (top: number[], under: number[]) => top.map((v, i) => v + under[i]! * (1 - top[3]!));
    const luminance = (el: Element, textColor?: string) => {
      let layer = textColor ? rgba(textColor) : [0, 0, 0, 0];
      for (let node: Element | null = el; node; node = node.parentElement) {
        const style = getComputedStyle(node);
        let background = rgba(style.backgroundColor);
        const before = getComputedStyle(node, "::before");
        if (before.content !== "none" && before.position === "absolute") {
          background = over(rgba(before.backgroundColor), background);
        }
        layer = over(layer, background).map((v) => v * Number(style.opacity));
      }
      const [r, g, b] = over(layer, [1, 1, 1, 1]).map((c) =>
        c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4,
      );
      return 0.2126 * r! + 0.7152 * g! + 0.0722 * b!;
    };

    const texts: [Element, string, string][] = [];
    const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
    while (walker.nextNode()) {
      const label = walker.currentNode.textContent!.trim();
      const el = walker.currentNode.parentElement!;
      if (label) texts.push([el, label, getComputedStyle(el)[el instanceof SVGElement ? "fill" : "color"]]);
    }
    const fields = "input:not([type=checkbox], [type=radio], [type=file], [type=hidden]), textarea";
    for (const field of document.querySelectorAll<HTMLInputElement>(fields)) {
      const pseudo = !field.value && field.placeholder ? "::placeholder" : null;
      const label = field.value || field.placeholder || `${field.type} field`;
      texts.push([field, label, getComputedStyle(field, pseudo).color]);
    }

    const problems: string[] = [];
    for (const [el, label, color] of texts) {
      if (el.getBoundingClientRect().width <= 1 || !el.checkVisibility({ checkOpacity: true, checkVisibilityCSS: true })) {
        continue;
      }
      const scale = el instanceof SVGGraphicsElement ? el.getScreenCTM()!.a : 1;
      const size = parseFloat(getComputedStyle(el).fontSize) * scale;
      if (size < 11) problems.push(`${Math.round(size * 10) / 10}px text: ${label}`);
      if (el.closest(':disabled, [aria-disabled="true"]')) continue;
      const background = luminance(el);
      const foreground = luminance(el, color);
      const ratio = (Math.max(background, foreground) + 0.05) / (Math.min(background, foreground) + 0.05);
      if (ratio < 4.5) problems.push(`contrast ${ratio.toFixed(2)}: ${label}`);
    }
    return problems;
  });
}

async function inBothThemes(page: Page, check: (page: Page) => Promise<string[]>) {
  const problems: string[] = [];
  for (const theme of ["light", "dark"]) {
    await page.evaluate(async (dark) => {
      document.documentElement.classList.toggle("dark", dark);
      const transitions = () => document.getAnimations().filter((a) => a instanceof CSSTransition);
      for (let running = transitions(); running.length; running = transitions()) {
        await Promise.all(running.map((a) => a.finished.catch(() => {})));
      }
    }, theme === "dark");
    problems.push(...[...new Set(await check(page))].map((problem) => `${theme} ${problem}`));
  }
  await page.evaluate(() => document.documentElement.classList.remove("dark"));
  return problems;
}

const CONTROL_ROLES = new Set([
  "button", "combobox", "link", "textbox", "searchbox", "spinbutton", "checkbox", "radio", "switch", "tab", "InputTime",
]);

/** Read from the browser's own accessibility tree, so it sees what a screen reader is given. */
async function accessibilityProblems(page: Page) {
  const cdp = await page.context().newCDPSession(page);
  const { nodes } = await cdp.send("Accessibility.getFullAXTree");
  const exposed = nodes.filter((node) => !node.ignored);
  const problems: string[] = [];
  for (const node of exposed) {
    if (!CONTROL_ROLES.has(node.role?.value)) continue;
    // A placeholder is gone once a value is typed, so it does not name a field.
    const source = node.name?.sources?.find((s) => s.value && !s.superseded);
    if (String(node.name?.value ?? "").trim() && source?.type !== "placeholder") continue;
    const { node: dom } = await cdp.send("DOM.describeNode", { backendNodeId: node.backendDOMNodeId! });
    problems.push(`no name: ${node.role!.value} <${dom.localName} ${(dom.attributes ?? []).join(" ").slice(0, 100)}>`);
  }
  await cdp.detach();
  // A dialog hides the rest of the page from the tree, <main> with it.
  const mains = exposed.filter((node) => node.role?.value === "main").length;
  if (mains !== 1 && !(await page.getByRole("dialog").count())) problems.push(`${mains} main landmarks`);
  return problems;
}

/** What is wrong with the screen as it stands. Text is measured in the light and the dark theme.
 *  Every control needs an accessible name, the page one <main> and headings, none empty, that start
 *  at level 1 without a skip. Also no dashes, sideways overflow or components that did not resolve. */
async function audit(page: Page, gridScrollsSideways: boolean) {
  const layout = await page.evaluate((gridScrollsSideways) => {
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

    const mains = document.querySelectorAll("main").length;
    if (mains !== 1) problems.push(`${mains} <main> elements`);
    const levels: number[] = [];
    for (const el of document.querySelectorAll("h1, h2, h3, h4, h5, h6")) {
      // An open dialog hides the page behind it with data-aria-hidden, and those headings still count.
      if (!el.checkVisibility({ checkVisibilityCSS: true }) || el.closest('[aria-hidden="true"]:not([data-aria-hidden])')) {
        continue;
      }
      if (el.textContent!.trim()) levels.push(Number(el.localName[1]));
      else problems.push(`empty ${el.localName}`);
    }
    if (levels[0] !== 1) problems.push(`headings start at ${levels[0] ? `h${levels[0]}` : "nothing"}`);
    levels.forEach((level, i) => {
      if (i && level > levels[i - 1]! + 1) problems.push(`headings skip from h${levels[i - 1]} to h${level}`);
    });
    return problems;
  }, gridScrollsSideways);
  return [...new Set([...layout, ...(await accessibilityProblems(page)), ...(await inBothThemes(page, textProblems))])];
}

async function offCenter(page: Page) {
  const sidebar = page.locator('[id^="dashboard-sidebar-"]');
  const left = (await sidebar.isVisible()) ? (await sidebar.boundingBox())!.width : 0;
  const message = (await invalid(page).boundingBox())!;
  const panelCenter = (left + page.viewportSize()!.width) / 2;
  return Math.abs(message.x + message.width / 2 - panelCenter);
}

for (const viewport of VIEWPORTS) {
  test(`every screen at ${viewport.width}x${viewport.height} has readable text and named controls`, async ({ page }) => {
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

    await page.goto("/auth/callback");
    await expect(page.getByText("Login was cancelled")).toBeVisible();
    await settle(page);
    await check("login callback without a code");

    // An exchange that never answers holds the other state of the page.
    const exchange = /\/auth\/telegram\/code$/;
    await page.route(exchange, () => {});
    await page.evaluate(() => sessionStorage.setItem("hf_tg_oidc", JSON.stringify({ verifier: "v", state: "s" })));
    const exchanging = page.waitForRequest(exchange);
    await page.goto("/auth/callback?code=c&state=s");
    await exchanging;
    await check("login callback signing in");
    await page.unroute(exchange);

    await mockFriend(page);
    await login(page);
    for (const screen of SCREENS) {
      await test.step(screen.name, async () => {
        if (screen.mock) await page.route(...screen.mock);
        await page.goto(screen.path());
        await settle(page);
        await screen.open?.(page);
        await expect(screen.ready(page).first(), screen.name).toBeVisible();
        await settle(page);
        await page.mouse.move(0, 0);
        await screen.hover?.(page).first().hover();
        await page.waitForTimeout(400);
        await check(screen.name, screen.gridScrollsSideways);
        if (screen.centered) expect.soft(await offCenter(page), `${screen.name} off center`).toBeLessThanOrEqual(2);
        if (screen.mock) await page.unroute(...screen.mock);
      });
    }
  });
}

/** The insets an iPhone reports in Telegram fullscreen, 93px at the top. */
function setTelegramInsets(page: Page) {
  return page.evaluate(() => {
    const { style } = document.documentElement;
    style.setProperty("--tg-safe-area-inset-top", "47px");
    style.setProperty("--tg-content-safe-area-inset-top", "46px");
    style.setProperty("--tg-safe-area-inset-bottom", "34px");
  });
}

const HEADERS = [
  { path: "/app", title: "Habits", button: "New habit" },
  { path: "/app/rooms", title: "Rooms", button: "New room" },
  { path: "/app/settings", title: "Settings" },
  { path: "/app/profile", title: "Profile" },
];

test("headers stay equally tall and keep their buttons off the line under Telegram's controls", async ({ page }) => {
  await page.setViewportSize({ width: 375, height: 812 });
  await login(page);
  const heights: Record<string, number> = {};
  for (const { path, title, button } of HEADERS) {
    await page.goto(path);
    await settle(page);
    const header = page.locator('[data-slot="root"]:has(> [data-slot="left"] > h1)').filter({ hasText: title });
    if (button) await expect(header.getByRole("button", { name: button })).toBeVisible();
    expect.soft((await header.boundingBox())!.height, `${title} header without an inset`).toBe(64);

    await setTelegramInsets(page);
    const { height, tops, gaps } = await header.evaluate((el) => {
      const box = el.getBoundingClientRect();
      const buttons = [...el.querySelectorAll("button")].filter((b) => b.checkVisibility());
      return {
        height: box.height,
        tops: buttons.map((b) => b.getBoundingClientRect().top),
        gaps: buttons.map((b) => box.bottom - b.getBoundingClientRect().bottom),
      };
    });
    if (button) {
      expect(gaps.length, `${title} header buttons`).toBeGreaterThan(0);
      expect.soft(Math.min(...tops), `${title} top of the header buttons`).toBeGreaterThanOrEqual(93);
      expect.soft(Math.min(...gaps), `${title} space under the header buttons`).toBeGreaterThanOrEqual(8);
    }
    heights[title] = height;
  }
  expect(new Set(Object.values(heights)).size, JSON.stringify(heights)).toBe(1);
});

async function openMeasurableHabitDialog(page: Page, viewport: { width: number; height: number }) {
  await page.setViewportSize(viewport);
  await login(page);
  await settle(page);
  await setTelegramInsets(page);
  await page.getByRole("button", { name: "New habit" }).click();
  const dialog = page.getByRole("dialog");
  await dialog.getByRole("radio", { name: "Measurable" }).click();
  await expect(dialog.getByPlaceholder("pages")).toBeAttached();
  await dialog.evaluate((el) => Promise.all(el.getAnimations().map((a) => a.finished)));
  return dialog;
}

for (const viewport of [{ width: 390, height: 844 }, { width: 844, height: 390 }]) {
  test(`a tall dialog stays between Telegram's insets at ${viewport.width}x${viewport.height}`, async ({ page }) => {
    const dialog = await openMeasurableHabitDialog(page, viewport);
    expect.soft((await dialog.boundingBox())!.y, "top of the dialog").toBeGreaterThanOrEqual(93);
    const footer = (await dialog.locator('[data-slot="footer"]').boundingBox())!;
    expect.soft(footer.y + footer.height, "bottom of the footer").toBeLessThanOrEqual(viewport.height - 34);
  });
}

test("a dialog keeps its fields and buttons in view when the keyboard leaves little height", async ({ page }) => {
  const dialog = await openMeasurableHabitDialog(page, { width: 360, height: 300 });
  await expect.soft(dialog.getByRole("button", { name: "Create" })).toBeInViewport({ ratio: 1 });
  const fieldArea = await dialog.locator('[data-slot="body"]').evaluate((el) => {
    const { paddingTop, paddingBottom } = getComputedStyle(el);
    return el.clientHeight - parseFloat(paddingTop) - parseFloat(paddingBottom);
  });
  expect.soft(fieldArea, "height left for the fields").toBeGreaterThanOrEqual(40);
});

test("a failed habits load offers a retry, not the empty state", async ({ page }) => {
  await login(page);
  await page.route(/\/habits\/overview/, (route) => route.fulfill({ status: 500, headers: CORS, json: {} }));
  await page.goto("/app");
  const retry = page.getByRole("button", { name: "Try again" });
  await expect(retry).toBeVisible();
  await expect(page.getByText("No habits yet")).toHaveCount(0);
  const close = (await page.getByRole("button", { name: "Close" }).boundingBox())!;
  expect.soft(Math.min(close.width, close.height), "toast close button").toBeGreaterThanOrEqual(24);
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

const dayKey = (ago: number) => new Date(Date.now() - ago * 86_400_000).toISOString().slice(0, 10);

/** Three habits in every palette color, with a value for each way a day can be drawn. */
const PALETTE_HABITS = PALETTE.flatMap((_, color) =>
  [
    { kind: "Yes", type: 0, target_type: 0, values: [2, 1, 3, 0] },
    { kind: "Least", type: 1, target_type: 0, values: [15000, 9900, 5000, 1000, 3, 0] },
    { kind: "Most", type: 1, target_type: 1, values: [5000, 20000, 0] },
  ].map(({ kind, values, ...shape }, i) => ({
    habit: {
      ...shape, id: 1000 + color * 3 + i, uuid: `p-${color}-${i}`, name: `${kind} ${color + 1}`, question: "",
      description: "", color, position: color * 3 + i, freq_num: 1, freq_den: 1, reminder_hour: null,
      reminder_min: null, reminder_days: 127, target_value: shape.type ? 10 : 0, unit: shape.type ? "pages" : "",
      created_at: "2026-01-01T00:00:00",
    },
    score: 0.5,
    streak: 4,
    entries: Object.fromEntries(values.map((value, ago) => [dayKey(ago), value])),
    notes: {},
  })),
);

async function mockPalette(page: Page) {
  await page.route(/\/api\/v1\/habits\//, (route) => {
    if (route.request().method() !== "GET") return route.continue();
    const { pathname } = new URL(route.request().url());
    if (pathname.endsWith("/overview")) return route.fulfill({ json: PALETTE_HABITS, headers: CORS });
    const item = PALETTE_HABITS.find((h) => String(h.habit.id) === pathname.split("/")[4]);
    if (!item) return route.continue();
    if (!pathname.endsWith("/stats/all")) return route.fulfill({ json: item.habit, headers: CORS });
    const { type, target_type, target_value } = item.habit;
    const json = {
      overview: { score_today: 0.5, score_month_diff: 0.1, score_year_diff: -0.1, total_count: 40, streak: 4 },
      scores: Array.from({ length: 60 }, (_, i) => ({ date: dayKey(59 - i), value: i / 60 })),
      history: { today: dayKey(0), first_weekday: 0, type, target_type, target_value, entries: item.entries },
      bar: Array.from({ length: 24 }, (_, i) => ({ date: dayKey((23 - i) * 7), value: (i + 1) * 700_000 })),
      weekdays: [0, 1, 2, 3, 4, 5, 6].map((weekday) => ({ weekday, value: weekday })),
      frequency: Array.from({ length: 30 }, (_, i) => ({
        month: `${2024 + Math.floor(i / 12)}-${String((i % 12) + 1).padStart(2, "0")}`,
        weekdays: [1, 2, 3, 4, 3, 2, 1],
      })),
      streaks: [1, 10, 30].map((length) => ({ start: dayKey(length * 3), end: dayKey(length * 2), length })),
      target: [{ period: "week", actual: 5, target: 10 }],
      notes: [{ date: dayKey(1), value: 2, notes: "A note" }],
    };
    return route.fulfill({ json, headers: CORS });
  });
}

test("all 20 habit colors are readable as names, values and history days", async ({ page }) => {
  test.setTimeout(240_000);
  await login(page);
  await mockPalette(page);
  await page.goto("/app");
  await settle(page);
  await expect(page.getByTestId("habit-row")).toHaveCount(PALETTE_HABITS.length);
  expect.soft(await inBothThemes(page, textProblems), "habits grid").toEqual([]);

  for (const { habit } of PALETTE_HABITS) {
    await page.evaluate(
      (path) => (window as any).useNuxtApp().$router.push(path),
      `/app/habits/${habit.id}`,
    );
    await expect(page.getByRole("heading", { name: habit.name })).toBeVisible();
    await expect(page.locator(`button[title="${dayKey(0)}"]`)).toBeVisible();
    await page.mouse.move(0, 0);
    expect.soft(await inBothThemes(page, textProblems), `${habit.name} in ${PALETTE[habit.color]}`).toEqual([]);
  }
});

test("charts that scroll sideways can be scrolled with the keyboard", async ({ page }) => {
  await page.setViewportSize(VIEWPORTS[0]!);
  await login(page);
  await mockPalette(page);
  await page.goto(`/app/habits/${PALETTE_HABITS[1]!.habit.id}`);
  await expect(stats(page)).toBeVisible();
  await settle(page);
  for (const name of ["Score chart", "History calendar", "Totals chart", "Frequency chart"]) {
    const chart = page.getByRole("group", { name });
    await chart.focus();
    await expect(chart, name).toBeFocused();
    const start = await chart.evaluate((el) => el.scrollLeft);
    await page.keyboard.press("ArrowLeft");
    await expect.poll(() => chart.evaluate((el) => el.scrollLeft), name).toBeLessThan(start);
    expect(await chart.evaluate((el) => getComputedStyle(el).outlineStyle), name).not.toBe("none");
  }
});

test("an unknown path shows a themed page that leads back to the app", async ({ page }) => {
  await login(page);
  await page.evaluate(() => localStorage.setItem("nuxt-color-mode", "dark"));
  await page.goto("/nope");
  await settle(page);
  await expect(page.locator("html")).toHaveClass(/dark/);
  await expect(page.getByRole("heading")).toHaveText("Page not found");
  await expect(page.getByText("Page not found")).toHaveCount(1);
  await page.getByRole("button", { name: "Back to app" }).click();
  await page.waitForURL("**/app");
  await expect(page.getByTestId("habit-row").first()).toBeVisible();
});
