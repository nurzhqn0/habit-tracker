import { expect, test } from "@playwright/test";

// Full happy path against a real backend (TEST_MODE=1 enables the dev login).
test("login → create habit → toggle days → charts → room → leaderboard", async ({ page }) => {
  await page.goto("/");
  await expect(page.getByText("Sign in to HabitFlow")).toBeVisible();

  // Dev login (bot username unset in e2e, so the fallback button renders).
  await page.getByRole("button", { name: /Dev login/ }).click();
  await page.waitForURL("**/app");

  // Create a habit.
  await page.getByRole("button", { name: "New habit" }).click();
  await page.getByPlaceholder("e.g. Meditate").fill("Read a book");
  await page.getByRole("button", { name: "Create", exact: true }).click();
  await expect(page.getByText("Read a book")).toBeVisible();

  // Toggle today + 2 previous days in the grid (days render newest-first).
  const row = page.getByTestId("habit-row").first();
  const cells = page.getByTestId("check-cell");
  for (let offset = 0; offset < 3; offset++) {
    await cells.nth(offset).click();
    await page.waitForTimeout(300);
  }

  // Streak badge appears after 3 consecutive days.
  await expect(row.getByText("3 days")).toBeVisible();

  // Detail page renders chart cards.
  await page.getByText("Read a book", { exact: true }).click();
  await page.waitForURL("**/app/habits/**");
  await expect(page.getByText("Score", { exact: true })).toBeVisible();
  await expect(page.getByText("History", { exact: true })).toBeVisible();
  await expect(page.getByText("Best streaks")).toBeVisible();
  await expect(page.getByText("current streak")).toBeVisible();

  // Rooms: create, add a room habit, link own habit, check leaderboard.
  await page.goto("/app/rooms");
  await page.getByRole("button", { name: "New room" }).click();
  await page.getByPlaceholder("e.g. Morning Crew").fill("Book Club");
  await page.getByRole("button", { name: "Create", exact: true }).click();
  await page.waitForURL("**/app/rooms/**");

  await page.getByRole("button", { name: "Add room habit" }).click();
  await page.locator("form input").first().fill("Daily reading");
  await page.getByRole("button", { name: "Create", exact: true }).click();
  await expect(page.getByTestId("room-habit-row").getByText("Daily reading")).toBeVisible();

  await page.getByRole("button", { name: "Habit options" }).click();
  await page.getByRole("menuitem", { name: "Attach personal habit" }).click();
  await page.getByRole("button", { name: "Read a book" }).click();
  await expect(page.getByText("Attached", { exact: true })).toBeVisible();

  await page.getByRole("tab", { name: "Leaderboard" }).click();
  await expect(page.getByText("(you)")).toBeVisible();
  await expect(page.getByText("1 linked habits")).toBeVisible();

  // Profile tab: own card, invite button, empty friend list.
  await page.locator("a:visible", { hasText: /^Profile$/ }).first().click();
  await page.waitForURL("**/app/profile");
  await expect(page.getByRole("button", { name: "Invite friend" })).toBeEnabled();
  await expect(page.getByText("No friends yet")).toBeVisible();
  await page.getByLabel("Friend username").fill("nobody_here");
  await page.getByRole("button", { name: "Send request" }).click();
  await expect(page.getByText("@nobody_here is not on HabitFlow yet", { exact: true })).toBeVisible();
});

test("habit edit form: share with all friends saves and reloads", async ({ page }) => {
  await page.goto("/");
  await page.getByRole("button", { name: /Dev login/ }).click();
  await page.waitForURL("**/app");

  await page.getByRole("button", { name: "New habit" }).click();
  await page.getByPlaceholder("e.g. Meditate").fill("Shared habit");
  await page.getByRole("button", { name: "Create", exact: true }).click();
  await page.getByText("Shared habit", { exact: true }).click();
  await page.waitForURL("**/app/habits/**");

  await page.getByRole("button", { name: "Edit" }).click();
  const section = page.getByTestId("share-section");
  await expect(section.getByText("No friends yet")).toBeVisible();
  await section.getByRole("switch").click();
  await expect(section.getByText("No friends yet")).toHaveCount(0);
  await page.getByRole("button", { name: "Save", exact: true }).click();
  await expect(section).toHaveCount(0);

  await page.getByRole("button", { name: "Edit" }).click();
  await expect(section.getByRole("switch")).toBeChecked();
});
