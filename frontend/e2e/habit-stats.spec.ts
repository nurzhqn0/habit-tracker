import { expect, test } from "@playwright/test";
import { login } from "./login";

test("a habit page loads its stats in one request, and a toggle refetches once", async ({
  page,
}) => {
  await login(page);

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

test("best days shows measured values in the habit's unit", async ({ page }) => {
  await login(page);
  const token = (await page.context().cookies()).find((c) => c.name === "hf_access")!.value;
  const headers = { authorization: `Bearer ${token}` };
  const habits = "http://localhost:8210/api/v1/habits";
  const today = new Date().toISOString().slice(0, 10);
  const { id } = await (
    await page.request.post(habits, {
      headers,
      data: { name: "Weekday pages", type: 1, color: 11, freq_num: 1, freq_den: 1, target_type: 0, target_value: 20, unit: "pages" },
    })
  ).json();
  await page.request.put(`${habits}/${id}/entries/${today}`, { headers, data: { value: 24500 } });

  await page.goto(`/app/habits/${id}`);
  const card = page.locator('[data-slot="root"]').filter({ has: page.getByText("Best days", { exact: true }) }).last();
  await expect(card.getByText("24.5", { exact: true })).toBeVisible();
  await expect(card.getByText("24500")).toHaveCount(0);

  await page.request.delete(`${habits}/${id}`, { headers });
});
