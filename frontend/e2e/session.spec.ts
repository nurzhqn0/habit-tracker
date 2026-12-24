import { expect, test, type Page, type Route } from "@playwright/test";
import { login } from "./login";

const pinia = (page: Page, expr: string) =>
  page.evaluate(`(() => { const s = window.useNuxtApp().$pinia._s; return ${expr}; })()`);

async function openHabits(page: Page) {
  await login(page);
  await expect(page.getByText("No habits yet").or(page.getByTestId("habit-row").first())).toBeVisible();
  await page.waitForLoadState("networkidle");
}

async function nav(page: Page, label: string) {
  await page.locator("a:visible", { hasText: new RegExp(`^${label}$`) }).first().click();
}

async function stored(page: Page, name: "hf_access" | "hf_refresh") {
  const cookie = (await page.context().cookies()).find((c) => c.name === name)?.value || null;
  const local = await page.evaluate((key) => localStorage.getItem(key), name);
  return { cookie, local };
}

/** Holds the next refresh. `answer` runs when it is sent and returns how to deliver the reply later. */
async function holdRefresh(
  page: Page,
  answer: (route: Route) => Promise<() => Promise<void>>,
  send = (page: Page) => nav(page, "Rooms"),
) {
  let release!: () => void;
  const released = new Promise<void>((resolve) => (release = resolve));
  let sent!: () => void;
  const held = new Promise<void>((resolve) => (sent = resolve));
  await page.route(
    "**/auth/refresh",
    async (route) => {
      const deliver = await answer(route);
      sent();
      await released;
      await deliver();
    },
    { times: 1 },
  );

  // An access token with a broken signature makes the next request answer 401, which sends the refresh.
  // The app hears of the new cookie through this event; a request sent sooner still carries the good token.
  await page.evaluate(async () => {
    const noticed = new Promise<void>((resolve) => {
      (window as any).cookieStore.addEventListener("change", (event: { changed: { name?: string }[] }) => {
        if (event.changed.some((cookie) => cookie.name === "hf_access")) resolve();
      });
    });
    const broken = `${localStorage.getItem("hf_access")}x`;
    document.cookie = `hf_access=${broken}; path=/; max-age=2592000; secure; samesite=none`;
    localStorage.setItem("hf_access", broken);
    await noticed;
  });
  await send(page);
  await held;

  return async (status: number) => {
    const response = page.waitForResponse("**/auth/refresh");
    release();
    const delivered = await response;
    expect(delivered.status()).toBe(status);
    await delivered.finished();
    await page.waitForTimeout(1000); // let the app act on the answer
  };
}

/** The server answers at once, so the token is rotated before the person logs out. */
const lateGrant = async (route: Route) => {
  const response = await route.fetch();
  return () => route.fulfill({ response });
};

const lateRefusal = async (route: Route) => () =>
  route.fulfill({
    status: 403,
    headers: { "access-control-allow-origin": "http://localhost:3210" },
    json: { detail: "Invalid refresh token" },
  });

/** Leaves the page that sent the refresh first, as someone on the way to a logout would. */
async function logout(page: Page) {
  await nav(page, "Settings");
  await expect(page.getByText("Appearance & tracking")).toBeVisible();
  await pinia(page, `s.get("auth").logout()`);
  await expect(page.getByText("Sign in to HabitFlow")).toBeVisible();
}

/** Signs in again without a page load, which would drop the held refresh. */
async function signInAgain(page: Page) {
  await page.getByRole("button", { name: /Dev login/ }).click();
  await expect(page.getByText("Sign in to HabitFlow")).toHaveCount(0);
}

test("a refresh granted after logout does not sign the person back in", async ({ page }) => {
  await openHabits(page);
  const deliver = await holdRefresh(page, lateGrant);
  await logout(page);
  await deliver(200);

  expect(await stored(page, "hf_refresh")).toEqual({ cookie: null, local: null });
  expect(await stored(page, "hf_access")).toEqual({ cookie: null, local: null });
  await page.reload();
  await page.waitForLoadState("networkidle");
  await expect(page.getByText("Sign in to HabitFlow")).toBeVisible();
});

test("a refresh granted after a new sign-in does not replace it", async ({ page }) => {
  await openHabits(page);
  const deliver = await holdRefresh(page, lateGrant);
  await logout(page);
  await signInAgain(page);
  const fresh = await stored(page, "hf_refresh");
  expect(fresh.local).toBeTruthy();
  expect(fresh.cookie).toBe(fresh.local);
  await deliver(200);

  expect(await stored(page, "hf_refresh")).toEqual(fresh);
});

test("a refresh refused after a new sign-in does not end it", async ({ page }) => {
  await openHabits(page);
  const deliver = await holdRefresh(page, lateRefusal);
  await logout(page);
  await signInAgain(page);
  const fresh = { access: await stored(page, "hf_access"), refresh: await stored(page, "hf_refresh") };
  expect(fresh.refresh.local).toBeTruthy();
  await deliver(403);

  expect({ access: await stored(page, "hf_access"), refresh: await stored(page, "hf_refresh") }).toEqual(fresh);
  await page.reload();
  await expect(page.getByText("No habits yet").or(page.getByTestId("habit-row").first())).toBeVisible();
});

test("a refresh answered after its page was left is stored whole", async ({ page }) => {
  await openHabits(page);
  const before = await stored(page, "hf_refresh");
  const deliver = await holdRefresh(page, lateGrant);
  await nav(page, "Settings");
  await expect(page.getByText("Appearance & tracking")).toBeVisible();
  await deliver(200);

  const after = await stored(page, "hf_refresh");
  expect(after.local).not.toBe(before.local);
  expect(after.cookie).toBe(after.local);
});

/** Starts creating a habit without waiting for the answer. */
async function createHabit(page: Page, name: string) {
  await pinia(
    page,
    `void s.get("habits").createHabit({ name: ${JSON.stringify(name)}, type: 0, color: 1, freq_num: 1, freq_den: 1 }).catch(() => {})`,
  );
}

const habitPosts = (page: Page) => {
  const statuses: number[] = [];
  page.on("response", (r) => {
    if (r.request().method() === "POST" && r.url().endsWith("/habits")) statuses.push(r.status());
  });
  return statuses;
};

test("a write waiting for a refresh is not repeated as the next person", async ({ page }) => {
  await openHabits(page);
  const posts = habitPosts(page);
  const deliver = await holdRefresh(page, lateGrant, (p) => createHabit(p, `Mine ${Date.now()}`));
  await logout(page);
  // The API knows one test user, so the next person is a token that names someone else.
  await page.evaluate(() => {
    const part = (value: object) => btoa(JSON.stringify(value)).replace(/=+$/, "");
    const user = { id: 987654, telegram_id: 987654, first_name: "Someone else" };
    const access_token = `${part({ alg: "HS256" })}.${part({ sub: "987654" })}.signature`;
    (window as any).useNuxtApp().$pinia._s.get("auth")._applyTokens({ access_token, refresh_token: "other", user });
  });
  await deliver(200);

  expect(posts).toEqual([401]);
});

test("a write waiting for a refresh is repeated when another tab refreshed first", async ({ page }) => {
  await openHabits(page);
  const posts = habitPosts(page);
  const other = await page.context().newPage();
  await other.goto("/app");
  await other.waitForLoadState("networkidle");
  const deliver = await holdRefresh(page, lateGrant, (p) => createHabit(p, `Shared ${Date.now()}`));
  const before = await stored(other, "hf_refresh");
  const refreshed = other.waitForResponse("**/auth/refresh");
  await nav(other, "Rooms");
  expect((await refreshed).status()).toBe(200);
  await expect.poll(async () => (await stored(other, "hf_refresh")).cookie).not.toBe(before.cookie);
  const fromOther = await stored(other, "hf_refresh");
  await deliver(200);

  expect(await stored(page, "hf_refresh")).toEqual(fromOther);
  expect(posts).toEqual([401, 201]);
});
