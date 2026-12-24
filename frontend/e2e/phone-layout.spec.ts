import { expect, test, type Page } from "@playwright/test";
import { login } from "./login";

const API = "http://localhost:8210/api/v1";

const seed = { token: "", habit: 0, steps: 0, room: 0 };

test.use({ viewport: { width: 390, height: 844 }, timezoneId: "UTC" });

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

  const habit = { type: 0, color: 11, freq_num: 1, freq_den: 1, target_type: 0, target_value: 0, unit: "" };
  seed.habit = (await api("POST", "/habits", { ...habit, name: "Morning stretching and breathing routine" })).id;
  seed.steps = (await api("POST", "/habits", { ...habit, type: 1, target_value: 10000, unit: "steps", name: "Steps" })).id;
  const today = new Date().toISOString().slice(0, 10);
  await api("PUT", `/habits/${seed.steps}/entries/${today}`, { value: 103_000_000 });
  seed.room = (await api("POST", "/rooms", { name: "Phone layout room", description: "" })).id;
  await api("POST", `/rooms/${seed.room}/habits`, { ...habit, name: "Phone layout room habit" });
});

test.afterAll(async () => {
  await api("DELETE", `/rooms/${seed.room}`);
  await api("DELETE", `/habits/${seed.steps}`);
  await api("DELETE", `/habits/${seed.habit}`);
});

async function openRoom(page: Page) {
  await login(page);
  await page.goto(`/app/rooms/${seed.room}`);
  await expect(page.getByTestId("room-habit-row")).toBeVisible();
}

const button = (page: Page, name: string) => page.getByRole("button", { name, exact: true });

test("the active room tab underline is not clipped by the tab list", async ({ page }) => {
  await openRoom(page);

  const clipped = await page.getByRole("tablist").locator('[data-slot="indicator"]').evaluate((bar) => {
    const list = bar.parentElement!;
    const clipBottom = list.getBoundingClientRect().top + list.clientTop + list.clientHeight;
    return bar.getBoundingClientRect().bottom - clipBottom;
  });

  expect(clipped).toBeLessThanOrEqual(0);
});

test("room header buttons that show only an icon are all the same width", async ({ page }) => {
  await openRoom(page);

  const widths = [];
  for (const name of ["Export", "Invite", "Room settings"]) {
    widths.push((await button(page, name).boundingBox())!.width);
  }

  expect(widths).toEqual([32, 32, 32]);
});

test("Delete room is in Room settings, behind a confirmation", async ({ page }) => {
  const id = (await api("POST", "/rooms", { name: "Room to delete", description: "" })).id;
  const exists = async () => (await api("GET", "/rooms")).some((room: { id: number }) => room.id === id);
  try {
    await login(page);
    await page.goto(`/app/rooms/${id}`);
    await expect(page.getByRole("heading", { name: "Room to delete" })).toBeVisible();
    await expect(button(page, "Room settings")).toBeVisible();
    await expect(button(page, "Delete room")).toHaveCount(0);

    await button(page, "Room settings").click();
    const settings = page.getByRole("dialog", { name: "Room settings" });
    const confirm = page.getByRole("dialog", { name: "Delete “Room to delete”?" });
    await settings.getByLabel("Name").fill("Edited name");
    await settings.getByRole("button", { name: "Delete room" }).click();
    await confirm.getByRole("button", { name: "Cancel" }).click();
    await expect(confirm).toHaveCount(0);
    await expect(settings.getByLabel("Name")).toHaveValue("Edited name");
    expect(await exists()).toBe(true);

    await settings.getByRole("button", { name: "Delete room" }).click();
    await confirm.getByRole("button", { name: "Delete room" }).click();
    await expect(page).toHaveURL(/\/app\/rooms$/);
    await expect(page.getByRole("dialog")).toHaveCount(0);
    await expect(page.locator("body")).not.toHaveCSS("pointer-events", "none");
    expect(await exists()).toBe(false);
  } finally {
    if (await exists()) await api("DELETE", `/rooms/${id}`);
  }
});

test("a room that could not be deleted stays open and says so", async ({ page }) => {
  await page.route(`${API}/rooms/${seed.room}`, (route) =>
    route.request().method() === "DELETE" ? route.fulfill({ status: 500, json: { detail: "" } }) : route.fallback(),
  );
  await openRoom(page);
  await button(page, "Room settings").click();
  await page.getByRole("dialog").getByRole("button", { name: "Delete room" }).click();
  await page.getByRole("dialog", { name: /^Delete/ }).getByRole("button", { name: "Delete room" }).click();

  await expect(page.getByText("Could not delete room", { exact: true })).toBeVisible();
  await expect(page.getByRole("dialog")).toHaveCount(0);
  await expect(page).toHaveURL(new RegExp(`/app/rooms/${seed.room}$`));
});

test("an admin who does not own the room gets no Delete room", async ({ page }) => {
  // The suite has one user, so the responses make them an admin of someone else's room.
  await page.route(`${API}/rooms/${seed.room}`, async (route) => {
    const response = await route.fetch();
    const room = await response.json();
    await route.fulfill({ response, json: { ...room, owner_id: room.owner_id + 1 } });
  });
  await page.route(`${API}/rooms/${seed.room}/members`, async (route) => {
    const response = await route.fetch();
    const members: object[] = await response.json();
    await route.fulfill({ response, json: members.map((member) => ({ ...member, role: "admin" })) });
  });
  await openRoom(page);
  await expect(button(page, "Leave room")).toBeVisible();

  await button(page, "Room settings").click();
  const settings = page.getByRole("dialog", { name: "Room settings" });
  await expect(settings.getByLabel("Name")).toBeVisible();
  await expect(settings.getByRole("button", { name: "Delete room" })).toHaveCount(0);
});

/** Where the Sort button sits, measured from the first row of the grid under it. */
async function sortPlace(page: Page, row: string) {
  const sort = (await button(page, "Sort").boundingBox())!;
  const first = (await page.getByTestId(row).first().boundingBox())!;
  return { x: sort.x, width: sort.width, height: sort.height, aboveFirstRow: first.y - sort.y };
}

test("Sort sits in the same grid cell on Habits as in a room", async ({ page }) => {
  await openRoom(page);
  const inRoom = await sortPlace(page, "room-habit-row");

  await page.goto("/app");
  await expect(page.getByTestId("habit-row").first()).toBeVisible();

  expect(await sortPlace(page, "habit-row")).toEqual(inRoom);
});

test("the whole Admin panel card opens the admin page, and desktop has no card", async ({ page }) => {
  await login(page);
  await page.goto("/app/settings");
  await expect(page.getByText("Appearance & tracking")).toBeVisible();
  const label = page.getByText("Admin panel", { exact: true });

  await page.setViewportSize({ width: 1280, height: 800 });
  await expect(label).toBeHidden();
  await page.setViewportSize({ width: 390, height: 844 });

  const text = (await label.boundingBox())!;
  await page.mouse.click(text.x, text.y - 10);

  await expect(page).toHaveURL(/\/app\/admin$/);
});

test("a long habit name in the page header ends in an ellipsis", async ({ page }) => {
  await login(page);
  await page.goto(`/app/habits/${seed.habit}`);
  await expect(page.getByText("Best streaks")).toBeVisible();

  const title = await page.getByRole("heading", { level: 1 }).evaluate((el) => {
    const style = getComputedStyle(el);
    return { cut: el.scrollWidth > el.clientWidth, display: style.display, textOverflow: style.textOverflow };
  });

  // text-overflow draws no ellipsis for the loose text of a flex box.
  expect(title).toEqual({ cut: true, display: "block", textOverflow: "ellipsis" });
});

test("the period select is as tall as the buttons beside it", async ({ page }) => {
  await login(page);
  const period = (await page.getByRole("combobox", { name: "Period" }).boundingBox())!;
  const newHabit = (await button(page, "New habit").boundingBox())!;

  expect(period.height).toBe(newHabit.height);
});

test("a six-digit total fits its column in Best days", async ({ page }) => {
  await login(page);
  await page.goto(`/app/habits/${seed.steps}`);
  const day = new Date().toLocaleDateString("en", { weekday: "short", timeZone: "UTC" });
  const total = page.getByText(day, { exact: true }).locator("xpath=..").getByText("103000", { exact: true });

  const spill = await total.evaluate((el) => {
    const text = document.createRange();
    text.selectNodeContents(el);
    return text.getBoundingClientRect().width - el.getBoundingClientRect().width;
  });
  expect(spill).toBeLessThanOrEqual(0);
});
