import { expect, test } from "@playwright/test";

test("a habit page loads its stats in one request, and a toggle refetches once", async ({
  page,
}) => {
  await page.goto("/");
  await page.getByRole("button", { name: /Dev login/ }).click();
  await page.waitForURL("**/app");

  await page.getByRole("button", { name: "New habit" }).click();
  await page.getByPlaceholder("e.g. Meditate").fill("Bundle habit");
  await page.getByRole("button", { name: "Create", exact: true }).click();
  await expect(page.getByText("Bundle habit")).toBeVisible();

  const statsRequests: string[] = [];
  page.on("request", (request) => {
    const { pathname } = new URL(request.url());
    if (pathname.includes("/stats/")) statsRequests.push(pathname.replace("/api/v1", ""));
  });

  await page.getByText("Bundle habit", { exact: true }).click();
  await page.waitForURL("**/app/habits/**");
  await expect(page.getByText("Best streaks")).toBeVisible();
  await page.waitForLoadState("networkidle");
  console.log("stats requests on open:", statsRequests.length, statsRequests.join(" "));
  expect(statsRequests).toHaveLength(1);

  statsRequests.length = 0;
  const refreshed = page.waitForResponse((r) => r.url().includes("/stats/all"));
  await page.locator('button[aria-label^="20"]:not([disabled])').last().click();
  await refreshed;
  await page.waitForLoadState("networkidle");
  console.log("stats requests on toggle:", statsRequests.length, statsRequests.join(" "));
  expect(statsRequests).toHaveLength(1);

  await page.getByRole("button", { name: "Delete" }).click();
  await page.getByRole("dialog").getByRole("button", { name: "Delete" }).click();
  await page.waitForURL("**/app");
});
