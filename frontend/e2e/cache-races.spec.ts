import { expect, test, type Page } from "@playwright/test";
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

test("room: a toggle survives a background reload that started before it", async ({ page }) => {
  await openHabits(page);
  const name = `Race ${Date.now()}`;
  await nav(page, "Rooms");
  await page.getByRole("button", { name: "New room" }).click();
  await page.getByPlaceholder("e.g. Morning Crew").fill(name);
  await page.getByRole("button", { name: "Create", exact: true }).click();
  await page.waitForURL("**/app/rooms/**");
  await page.getByRole("button", { name: "Add room habit" }).click();
  await page.locator("form input").first().fill("Race habit");
  await page.getByRole("button", { name: "Create", exact: true }).click();
  await expect(page.getByTestId("room-habit-row").getByText("Race habit")).toBeVisible();
  await page.waitForLoadState("networkidle");

  await nav(page, "Rooms");
  await expect(page.getByText(name)).toBeVisible();
  await page.waitForLoadState("networkidle");
  // Slow network for the room-habits GET only; the toggle POST is fast.
  await page.route(/\/rooms\/\d+\/habits\?/, async (route) => {
    if (route.request().method() !== "GET") return route.continue();
    const res = await route.fetch(); // server answers now, response arrives late
    await new Promise((r) => setTimeout(r, 2500));
    await route.fulfill({ response: res });
  });
  await page.getByText(name).click();
  const cell = page.getByTestId("check-cell").first();
  await expect(cell).toBeVisible({ timeout: 800 }); // cached paint
  const togglePosted = page.waitForResponse((r) => /\/toggle$/.test(r.url()));
  await cell.click();
  await togglePosted;
  await page.waitForTimeout(200);
  const after = await pinia(page, `JSON.stringify(s.get("room").habits[0].entries)`);
  await page.waitForTimeout(3500); // let the stale background GET land
  const settled = await pinia(page, `JSON.stringify(s.get("room").habits[0].entries)`);
  await page.unrouteAll({ behavior: "ignoreErrors" });
  await page.reload();
  await expect(page.getByTestId("check-cell").first()).toBeVisible();
  await page.waitForLoadState("networkidle");
  const server = await pinia(page, `JSON.stringify(s.get("room").habits[0].entries)`);
  expect(settled).toBe(server);
});

test("habit detail: an older refresh landing last does not undo a toggle", async ({ page }) => {
  await openHabits(page);
  const name = `Detail ${Date.now()}`;
  try {
    await page.getByRole("button", { name: "New habit" }).click();
    await page.getByPlaceholder("e.g. Meditate").fill(name);
    await page.getByRole("button", { name: "Create", exact: true }).click();
    await page.getByText(name, { exact: true }).click();
    await page.waitForURL("**/app/habits/**");
    await expect(page.getByText("Best streaks")).toBeVisible();
    await page.waitForLoadState("networkidle");
    const key = await pinia(page, `Object.keys(s.get("cache").entries).find(k => /^stats:\\/habits\\/\\d+$/.test(k))`);
    await nav(page, "Habits");
    await page.waitForLoadState("networkidle");

    let first = true;
    await page.route(/\/stats\/all/, async (route) => {
      if (!first) return route.continue();
      first = false;
      const res = await route.fetch();
      await new Promise((r) => setTimeout(r, 3000));
      await route.fulfill({ response: res });
    });
    await page.getByText(name, { exact: true }).click();
    await expect(page.getByText("Best streaks")).toBeVisible({ timeout: 800 });
    const cells = page.locator("button[title^='20']:not([disabled])");
    const date = await cells.last().getAttribute("title");
    const posted = page.waitForResponse((r) => /\/toggle$/.test(r.url()), { timeout: 5000 });
    await cells.last().click({ timeout: 5000 });
    await posted;
    await page.waitForTimeout(1000);
    const afterToggle = await pinia(page, `s.get("cache").entries["${key}"].heatmap.entries["${date}"]`);
    await page.waitForTimeout(3000);
    const settled = await pinia(page, `s.get("cache").entries["${key}"].heatmap.entries["${date}"]`);
    expect(settled).toBe(afterToggle);
  } finally {
    const habitId = await pinia(page, `s.get("habits").items.find((i) => i.habit.name === "${name}")?.habit.id ?? 0`);
    if (habitId) await pinia(page, `s.get("habits").deleteHabit(${habitId})`);
  }
});

test("a preferences save from the previous session does not land in the next one", async ({ page }) => {
  await openHabits(page);
  await nav(page, "Settings");
  await expect(page.getByText("Appearance & tracking")).toBeVisible();
  await page.waitForLoadState("networkidle");
  await page.route(/\/me\/preferences$/, async (route) => {
    if (route.request().method() === "PATCH") await new Promise((r) => setTimeout(r, 4000));
    await route.continue();
  });
  const toggle = page.getByRole("switch").last(); // show_question_marks
  await toggle.click(); // PATCH now in flight
  await page.waitForTimeout(200);
  await pinia(page, `s.get("auth").logout()`);
  await page.waitForURL("**/app");
  // Second account: same backend user (TEST_MODE has one), presented with a different id.
  await page.route(/\/auth\/test-login$/, async (route) => {
    const res = await route.fetch();
    const body = await res.json();
    body.user = { ...body.user, id: 424242, username: "otheruser", first_name: "Other" };
    await route.fulfill({ response: res, json: body });
  });
  await page.getByRole("button", { name: /Dev login/ }).click();
  await page.waitForTimeout(500);
  expect(await pinia(page, `s.get("auth").user.username`)).toBe("otheruser");
  const own = await pinia(page, `s.get("cache").entries["me/preferences"]?.show_question_marks`);
  await page.waitForTimeout(4500); // A's PATCH lands
  expect(await pinia(page, `s.get("cache").entries["me/preferences"]?.show_question_marks`)).toBe(own);

  // The server kept A's change; undo it so later specs start from default preferences.
  await page.unrouteAll({ behavior: "ignoreErrors" });
  await page.route(/\/me$/, async (route) => {
    const res = await route.fetch();
    await route.fulfill({ response: res, json: { ...(await res.json()), id: 424242, username: "otheruser" } });
  });
  await nav(page, "Settings");
  await expect(page.getByText("Appearance & tracking")).toBeVisible();
  const restored = page.waitForResponse((r) => /\/me\/preferences$/.test(r.url()) && r.request().method() === "PATCH");
  await toggle.click();
  await restored;
});

const API = "http://localhost:8210/api/v1";
const api = (page: Page, path: string, method = "GET", body?: unknown) =>
  page.evaluate(
    async ([url, verb, payload]) => {
      const res = await fetch(url as string, {
        method: verb as string,
        headers: {
          Authorization: `Bearer ${localStorage.getItem("hf_access")}`,
          "Content-Type": "application/json",
        },
        body: payload ? JSON.stringify(payload) : undefined,
      });
      return res.status === 204 ? null : res.json();
    },
    [`${API}${path}`, method, body] as const,
  );

test("habit detail: a slow score-bucket fetch landing after a toggle's refresh does not undo the chart", async ({
  page,
}) => {
  await openHabits(page);
  const name = `Bucket ${Date.now()}`;
  let habitId = 0;
  try {
    await page.getByRole("button", { name: "New habit" }).click();
    await page.getByPlaceholder("e.g. Meditate").fill(name);
    await page.getByRole("button", { name: "Create", exact: true }).click();
    await page.getByText(name, { exact: true }).click();
    await page.waitForURL("**/app/habits/**");
    await expect(page.getByText("Best streaks")).toBeVisible();
    await page.waitForLoadState("networkidle");
    habitId = Number(page.url().split("/").pop());
    const stats = `stats:/habits/${habitId}`;

    let first = true;
    await page.route(/\/stats\/all\?.*score_bucket=week/, async (route) => {
      if (!first) return route.continue();
      first = false;
      const res = await route.fetch(); // answered before the toggle
      await new Promise((r) => setTimeout(r, 3000));
      await route.fulfill({ response: res });
    });
    await page.getByRole("combobox").first().click();
    await page.getByRole("option", { name: "week" }).click();
    const refreshed = page.waitForResponse((r) => /\/stats\/all\?.*score_bucket=week/.test(r.url()));
    await page.locator("button[title^='20']:not([disabled])").last().click();
    await refreshed;
    await page.waitForTimeout(3500); // let the slow, older response land
    const settled = await pinia(page, `JSON.stringify(s.get("cache").entries["${stats}"].scorePoints.slice(-1))`);
    const server = JSON.stringify((await api(page, `/habits/${habitId}/stats/all?score_bucket=week&bar_bucket=week`)).scores.slice(-1));
    expect(settled).toBe(server);
  } finally {
    await page.unrouteAll({ behavior: "ignoreErrors" });
    if (habitId) await api(page, `/habits/${habitId}`, "DELETE");
  }
});

test("room: a period change right after a revisit keeps the fresh room from the reload", async ({ page }) => {
  await openHabits(page);
  const name = `Rename ${Date.now()}`;
  let roomId = 0;
  try {
    await nav(page, "Rooms");
    await page.getByRole("button", { name: "New room" }).click();
    await page.getByPlaceholder("e.g. Morning Crew").fill(name);
    await page.getByRole("button", { name: "Create", exact: true }).click();
    await page.waitForURL("**/app/rooms/**");
    roomId = Number(page.url().split("/").pop());
    await page.getByRole("button", { name: "Add room habit" }).click();
    await page.locator("form input").first().fill("Daily reading");
    await page.getByRole("button", { name: "Create", exact: true }).click();
    await expect(page.getByTestId("room-habit-row")).toBeVisible();
    await page.waitForLoadState("networkidle");
    await nav(page, "Rooms");
    await page.waitForLoadState("networkidle");
    // Renamed elsewhere while we were away.
    await api(page, `/rooms/${roomId}`, "PATCH", {
      name: `${name} renamed`,
      description: "",
      show_leaderboard: true,
      show_members: true,
    });
    await page.route(new RegExp(`/rooms/${roomId}$`), async (route) => {
      const res = await route.fetch();
      await new Promise((r) => setTimeout(r, 1500));
      await route.fulfill({ response: res });
    });
    await page.getByText(name).first().click();
    await page.waitForTimeout(100);
    await page.getByRole("combobox", { name: "Period" }).click();
    await page.getByRole("option", { name: "Month" }).click();
    await page.waitForTimeout(3000);
    expect(await pinia(page, `s.get("room").room?.name`)).toBe((await api(page, `/rooms/${roomId}`)).name);
  } finally {
    await page.unrouteAll({ behavior: "ignoreErrors" });
    if (roomId) await api(page, `/rooms/${roomId}`, "DELETE");
  }
});
