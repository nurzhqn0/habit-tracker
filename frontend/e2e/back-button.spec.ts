import { expect, test, type Page } from "@playwright/test";
import { login } from "./login";

// Telegram hands a Mini App its initData in the URL hash. The real SDK reads it from there and
// tells the client what to draw through TelegramWebviewProxy, so nothing needs to be faked in the SDK.
const launch = (version: string, startParam = "") =>
  `#tgWebAppData=${encodeURIComponent(`auth_date=1&hash=stub&start_param=${startParam}`)}&tgWebAppVersion=${version}&tgWebAppPlatform=tdesktop`;

type TgWindow = {
  tgEvents: [string, { is_visible?: boolean }][];
  Telegram: { WebView: { receiveEvent: (type: string) => void } };
  useNuxtApp: () => {
    isHydrating?: boolean;
    $router: {
      push: (path: string) => unknown;
      beforeEach: (guard: (to: { path: string }) => unknown) => void;
      afterEach: (hook: (to: { path: string }) => void) => void;
    };
  };
};

const hydrated = (page: Page) =>
  page.waitForFunction(() => (window as unknown as Partial<TgWindow>).useNuxtApp?.().isHydrating === false);

async function openInTelegram(page: Page, version = "8.0") {
  const session = await (await page.request.post("http://localhost:8210/api/v1/auth/test-login")).json();
  await page.route("**/auth/telegram/miniapp", (route) =>
    route.fulfill({ json: session, headers: { "access-control-allow-origin": "http://localhost:3210" } }),
  );
  await page.addInitScript(() => {
    const w = window as unknown as TgWindow & { TelegramWebviewProxy: unknown };
    w.tgEvents = [];
    w.TelegramWebviewProxy = {
      postEvent: (type: string, data: string) => w.tgEvents.push([type, JSON.parse(data)]),
    };
  });
  await page.goto(`/app${launch(version)}`);
  await hydrated(page);
  await expect(page.locator("#dashboard-panel-habits")).toBeVisible();
  return session as { access_token: string };
}

const sent = (page: Page, type: string) =>
  page.evaluate(
    (type) => (window as unknown as TgWindow).tgEvents.filter(([t]) => t === type).map(([, data]) => data),
    type,
  );

const nativeBackShown = async (page: Page) =>
  (await sent(page, "web_app_setup_back_button")).at(-1)?.is_visible ?? false;

const pressNativeBack = (page: Page) =>
  page.evaluate(() => (window as unknown as TgWindow).Telegram.WebView.receiveEvent("back_button_pressed"));

const NESTED = [
  ["habit-detail", "/app/habits/1", "/app"],
  ["friend", "/app/friends/1", "/app/profile"],
  ["friend-habit-detail", "/app/friends/1/habits/1", "/app/friends/1"],
  ["room-detail", "/app/rooms/1", "/app/rooms"],
  ["member-habits", "/app/rooms/1/members/1", "/app/rooms/1"],
  ["member-habit-detail", "/app/rooms/1/members/1/habits/1", "/app/rooms/1/members/1"],
  ["admin-user", "/app/admin/users/1", "/app/admin"],
  ["admin-habit-detail", "/app/admin/users/1/habits/1", "/app/admin/users/1"],
  ["admin-room", "/app/admin/rooms/1", "/app/admin"],
] as const;

/** Visits every nested page. Data requests are left unanswered, so each page stays on screen
 *  in its loading state instead of redirecting away from a record that does not exist. */
async function eachNestedPage(page: Page, check: (path: string, parent: string) => Promise<void>) {
  await page.route("**/api/v1/**", () => {});
  for (const [id, path, parent] of NESTED) {
    await page.evaluate((to) => void (window as unknown as TgWindow).useNuxtApp().$router.push(to), path);
    await expect(page.locator(`#dashboard-panel-${id}`)).toBeVisible();
    await check(path, parent);
  }
}

const arrow = (page: Page) => page.getByLabel("Back", { exact: true });
const themeButton = (page: Page) => page.getByRole("button", { name: /Switch to (dark|light) mode/ });

test("in a browser the desktop sidebar has the color mode button", async ({ page }) => {
  await login(page);
  await expect(themeButton(page)).toBeVisible();
});

test("in a browser the back arrow of every nested page leads to its parent", async ({ page }) => {
  await login(page);
  await eachNestedPage(page, async (path, parent) => {
    await expect(arrow(page), path).toHaveAttribute("href", parent);
  });
});

test("in a browser inviting a friend copies the link", async ({ page, context }) => {
  await context.grantPermissions(["clipboard-read", "clipboard-write"]);
  await page.route("https://t.me/**", (route) => route.abort());
  await login(page);
  await page.locator("a:visible", { hasText: /^Profile$/ }).first().click();
  await page.getByRole("button", { name: "Invite friend" }).click();
  await expect(page.getByText("Invite link copied", { exact: true })).toBeVisible();
  expect(await page.evaluate(() => navigator.clipboard.readText())).toContain("startapp=friend_");
});

test("in Telegram every nested page has Telegram's Back button, which leads to its parent, and no arrow", async ({ page }) => {
  await openInTelegram(page);
  await eachNestedPage(page, async (path, parent) => {
    await expect(arrow(page), path).toHaveCount(0);
    expect(await nativeBackShown(page), path).toBe(true);
    await pressNativeBack(page);
    await expect(page, path).toHaveURL(new RegExp(`${parent}$`));
  });
  // The last page leads to the admin page, which has no arrow of its own.
  await pressNativeBack(page);
  await expect(page).toHaveURL(/\/app\/settings$/);
});

test("in Telegram the main pages have no Back button", async ({ page }) => {
  await openInTelegram(page);
  await page.route("**/api/v1/**", () => {});
  for (const name of ["Rooms", "Profile", "Settings", "Habits"]) {
    await page.evaluate(() => void (window as unknown as TgWindow).useNuxtApp().$router.push("/app/habits/1"));
    await expect.poll(() => nativeBackShown(page), name).toBe(true);
    await page.locator("a:visible", { hasText: new RegExp(`^${name}$`) }).first().click();
    await expect.poll(() => nativeBackShown(page), name).toBe(false);
  }
});

test("in Telegram a page that finishes loading after the user went elsewhere leaves Back alone", async ({ page }) => {
  await openInTelegram(page);
  await page.route("**/api/v1/**", () => {});
  await page.evaluate(() => {
    const w = window as unknown as TgWindow & { finishLoading: () => void; navigations: string[] };
    const router = w.useNuxtApp().$router;
    w.navigations = [];
    router.afterEach((to) => w.navigations.push(to.path));
    return new Promise<void>((settingsIsLoading) => {
      router.beforeEach((to) => {
        if (to.path !== "/app/settings") return;
        settingsIsLoading();
        return new Promise<void>((resolve) => (w.finishLoading = resolve));
      });
      router.push("/app/settings");
    });
  });
  await page.evaluate(() => void (window as unknown as TgWindow).useNuxtApp().$router.push("/app/rooms/1"));
  await expect(page.locator("#dashboard-panel-room-detail")).toBeVisible();

  await page.evaluate(() => (window as unknown as { finishLoading: () => void }).finishLoading());
  await expect
    .poll(() => page.evaluate(() => (window as unknown as { navigations: string[] }).navigations))
    .toEqual(["/app/rooms/1", "/app/settings"]);

  expect(await nativeBackShown(page)).toBe(true);
  await pressNativeBack(page);
  await expect(page).toHaveURL(/\/app\/rooms$/);
});

test("in Telegram Back from a page without a parent does not use the parent of the page before", async ({ page }) => {
  await openInTelegram(page);
  await page.route("**/api/v1/**", () => {});
  const open = (path: string) =>
    page.evaluate((to) => void (window as unknown as TgWindow).useNuxtApp().$router.push(to), path);
  await open("/app/friends/1");
  await expect(page.locator("#dashboard-panel-friend")).toBeVisible();
  await open("/app/rooms/join/code");
  await expect(page).toHaveURL(/\/join\/code$/);
  await pressNativeBack(page);
  await expect(page).toHaveURL(/\/app$/);
});

test("in Telegram Back leads out of a room opened directly or by an invite link", async ({ page }) => {
  const { access_token } = await openInTelegram(page);
  const headers = { Authorization: `Bearer ${access_token}` };
  const rooms = "http://localhost:8210/api/v1/rooms";
  const room = await (await page.request.post(rooms, { headers, data: { name: "Back room", description: "" } })).json();
  const path = `/app/rooms/${room.id}`;
  const previous = () => page.evaluate(() => window.history.state?.back);
  try {
    await page.goto(`${path}${launch("8.0")}`);
    await hydrated(page);
    await expect(arrow(page)).toHaveCount(0);
    expect(await previous(), "opened directly").toBeNull();
    await pressNativeBack(page);
    await expect(page, "opened directly").toHaveURL(/\/app\/rooms$/);

    // The SDK keeps start_param over a reload, so the join link sends the user to the same room again.
    await page.goto("about:blank");
    await page.goto(`/app${launch("8.0", `join_${room.invite_code}`)}`);
    await expect(page).toHaveURL(new RegExp(`${path}$`));
    await page.reload();
    // The join page also has the room as its previous page, and Back leads elsewhere from there.
    const current = () => page.evaluate(() => [window.location.pathname, window.history.state?.back]);
    await expect.poll(current, "after the reload").toEqual([path, path]);
    await pressNativeBack(page);
    await expect(page, "after a reload").toHaveURL(/\/app\/rooms$/);
  } finally {
    await page.request.delete(`${rooms}/${room.id}`, { headers });
  }
});

test("in a Telegram too old for a native Back button the arrow stays", async ({ page }) => {
  await openInTelegram(page, "6.0");
  await eachNestedPage(page, async (path) => {
    await expect(arrow(page), path).toBeVisible();
  });
  expect(await sent(page, "web_app_setup_back_button")).toEqual([]);
});

test("in Telegram the theme button stays hidden and invite opens Telegram's share sheet", async ({ page }) => {
  await openInTelegram(page);
  await page.locator("a:visible", { hasText: /^Profile$/ }).first().click();
  await page.getByRole("button", { name: "Invite friend" }).click();
  await expect.poll(async () => (await sent(page, "web_app_open_tg_link")).length).toBe(1);
  await expect(themeButton(page)).toHaveCount(0);
});

/** Creates a habit, loads its page so that the server renders it too, and expects a clean hydration. */
async function loadHabitPage(page: Page, token: string, hash: string, arrows: number) {
  const headers = { Authorization: `Bearer ${token}` };
  const habit = await (
    await page.request.post("http://localhost:8210/api/v1/habits", {
      headers,
      data: { name: "Back button", type: 0, color: 1, freq_num: 1, freq_den: 1 },
    })
  ).json();
  const mismatches: string[] = [];
  page.on("console", (message) => {
    if (/hydrat/i.test(message.text())) mismatches.push(message.text());
  });
  try {
    await page.goto(`/app/habits/${habit.id}${hash}`);
    await page.reload();
    await hydrated(page);
    await expect(page.locator("#dashboard-panel-habit-detail")).toBeVisible();
    await expect(arrow(page)).toHaveCount(arrows);
    expect(mismatches).toEqual([]);
  } finally {
    await page.request.delete(`http://localhost:8210/api/v1/habits/${habit.id}`, { headers });
  }
}

test("in a browser a nested page loads without a hydration mismatch", async ({ page }) => {
  await login(page);
  const cookie = (await page.context().cookies()).find((c) => c.name === "hf_access")!;
  await loadHabitPage(page, cookie.value, "", 1);
});

test("in Telegram a nested page loads without a hydration mismatch", async ({ page }) => {
  const session = await openInTelegram(page);
  await loadHabitPage(page, session.access_token, launch("8.0"), 0);
});
