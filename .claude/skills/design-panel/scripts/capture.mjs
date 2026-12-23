import { execFile } from "node:child_process";
import { mkdirSync, writeFileSync } from "node:fs";
import { createRequire } from "node:module";
import { join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const root = fileURLToPath(new URL("../../../../", import.meta.url));
const { chromium } = createRequire(join(root, "frontend/package.json"))("@playwright/test");

const WEB = process.env.WEB ?? "http://localhost:3311";
const API = process.env.API ?? "http://localhost:8311/api/v1";
const WIDTHS = { 390: 844, 768: 1024, 1280: 800 };
const IPHONE_TELEGRAM_INSETS = {
  "--tg-safe-area-inset-top": "47px",
  "--tg-content-safe-area-inset-top": "46px",
  "--tg-safe-area-inset-bottom": "34px",
};

const JOBS = [
  { theme: "light", widths: [390], scanPort: 9333 },
  { theme: "dark", widths: [390], scanPort: 9334 },
  { theme: "light", widths: [768, 1280] },
  { theme: "dark", widths: [768, 1280] },
];

if (!process.argv[2]) throw new Error("usage: node capture.mjs <output folder>");
const out = resolve(process.argv[2]);
mkdirSync(out, { recursive: true });

const stats = (page) => page.getByText("Best streaks");
const SCREENS = [
  { name: "habits", path: () => "/app", ready: (p) => p.getByTestId("habit-row").first() },
  {
    name: "create-habit",
    path: () => "/app",
    open: (p) => p.getByRole("button", { name: "New habit" }).click(),
    ready: (p) => p.getByPlaceholder("e.g. Meditate"),
  },
  {
    name: "create-habit-number",
    path: () => "/app",
    open: async (p) => {
      await p.getByRole("button", { name: "New habit" }).click();
      await p.getByRole("dialog").getByText("Measurable").click();
    },
    ready: (p) => p.getByPlaceholder("e.g. Meditate"),
  },
  { name: "habit-yesno", path: (s) => `/app/habits/${s.yesNo}`, ready: stats },
  { name: "habit-number", path: (s) => `/app/habits/${s.number}`, ready: stats },
  { name: "rooms", path: () => "/app/rooms", ready: (p) => p.getByRole("link", { name: /Morning club/ }) },
  { name: "room", path: (s) => `/app/rooms/${s.room}`, ready: (p) => p.getByTestId("room-habit-row") },
  { name: "profile", path: () => "/app/profile", ready: (p) => p.getByRole("button", { name: "Invite friend" }) },
  { name: "settings", path: () => "/app/settings", ready: (p) => p.getByText("Appearance & tracking") },
];

function run(command, args) {
  return new Promise((done) => {
    execFile(command, args, { cwd: root, timeout: 180_000, maxBuffer: 1 << 26 }, (error, stdout) => {
      try {
        done(JSON.parse(stdout));
      } catch {
        done({ failed: error?.killed ? "timed out" : String(error ?? "no JSON in the output") });
      }
    });
  });
}

/** Node may run under Rosetta, and impeccable would then replace its arm64 engine on every run. */
function detect(port) {
  const args = [join(root, ".claude/skills/impeccable/scripts/impeccable"), "detect", "--json", "--cdp", String(port)];
  return process.platform === "darwin" ? run("arch", ["-arm64", ...args]) : run(args[0], args.slice(1));
}

const accesslint = (port, url) =>
  run("npx", ["-y", "@accesslint/cli@0.13.0", "scan", url, "--attach", "--port", String(port), "--format", "json"]);

async function login(page) {
  await page.goto(WEB);
  await page.waitForFunction(() => window.useNuxtApp?.().isHydrating === false);
  await page.getByRole("button", { name: /Dev login/ }).click();
  await page.getByText("Sign in to HabitFlow").waitFor({ state: "detached" });
}

async function seed(page) {
  const token = (await page.context().cookies()).find((c) => c.name === "hf_access").value;
  const api = async (method, path, data) => {
    const response = await fetch(API + path, {
      method,
      headers: { authorization: `Bearer ${token}`, "content-type": "application/json" },
      body: data && JSON.stringify(data),
    });
    if (!response.ok) throw new Error(`${method} ${path}: ${response.status} ${await response.text()}`);
    return response.status === 204 ? null : response.json();
  };

  let habits = await api("GET", "/habits");
  if (!habits.length) {
    const base = { type: 0, freq_num: 1, freq_den: 1, target_type: 0, target_value: 0, unit: "", question: "" };
    const specs = [
      { name: "Meditate", color: 13 },
      { name: "Walk 10 000 steps before the evening meal", color: 7, type: 1, target_value: 10000, unit: "steps" },
      { name: "Читать перед сном", color: 10, type: 1, target_value: 20, unit: "pages" },
      { name: "Exercise", color: 1, freq_num: 3, freq_den: 7 },
    ];
    for (const spec of specs) {
      const { id } = await api("POST", "/habits", { ...base, ...spec });
      const days = Array.from({ length: 90 }, (_, ago) => ago).filter((ago) => (ago * 7 + id) % 5);
      await Promise.all(
        days.map((ago) => {
          const date = new Date(Date.now() - ago * 86_400_000).toISOString().slice(0, 10);
          const value = spec.type ? Math.round(spec.target_value * (0.5 + ((ago * 3) % 10) / 10)) * 1000 : 2;
          return api("PUT", `/habits/${id}/entries/${date}`, { value });
        }),
      );
    }
    const room = await api("POST", "/rooms", { name: "Morning club", description: "Up before seven" });
    await api("POST", `/rooms/${room.id}/habits`, { ...base, name: "Wake up early", color: 4 });
    habits = await api("GET", "/habits");
  }
  const rooms = await api("GET", "/rooms");
  return {
    yesNo: habits.find((h) => h.type === 0).id,
    number: habits.find((h) => h.type === 1).id,
    room: rooms[0].id,
  };
}

async function capture({ theme, widths, scanPort }, ids) {
  const browser = await chromium.launch({ args: scanPort ? [`--remote-debugging-port=${scanPort}`] : [] });
  const context = await browser.newContext({ timezoneId: "UTC", reducedMotion: "reduce" });
  const page = await context.newPage();
  const problems = [];
  await login(page);

  for (const screen of SCREENS) {
    try {
      for (const width of widths) {
        const height = WIDTHS[width];
        await page.setViewportSize({ width, height });
        await page.goto(WEB + screen.path(ids));
        await page.waitForFunction(() => window.useNuxtApp?.().isHydrating === false);
        await page.waitForLoadState("networkidle");
        await screen.open?.(page);
        await screen.ready(page).waitFor({ timeout: 10_000 });
        await page.mouse.move(0, 0);
        await page.evaluate(
          ({ dark, insets }) => {
            document.documentElement.classList.toggle("dark", dark);
            for (const [name, value] of Object.entries(insets)) document.documentElement.style.setProperty(name, value);
          },
          { dark: theme === "dark", insets: width === 390 ? IPHONE_TELEGRAM_INSETS : {} },
        );
        // Pages scroll inside the dashboard panel, so a full-page screenshot stops at the fold.
        const hidden = await page.evaluate(() => {
          const body = document.querySelector('[id^="dashboard-panel-"] [data-slot="body"]');
          return body ? body.scrollHeight - body.clientHeight : 0;
        });
        await page.setViewportSize({ width, height: height + hidden });
        await page.waitForTimeout(400);
        await page.screenshot({ path: join(out, `${screen.name}-${theme}-${width}.png`) });
        await page.setViewportSize({ width, height });
        if (!scanPort) continue;
        const [impeccable, a11y] = await Promise.all([detect(scanPort), accesslint(scanPort, page.url())]);
        for (const [tool, result] of Object.entries({ impeccable, a11y })) {
          if (result.failed) problems.push(`${screen.name} ${theme} ${tool}: ${result.failed}`);
        }
        writeFileSync(
          join(out, `scan-${screen.name}-${theme}.json`),
          JSON.stringify({ impeccable, accesslint: a11y.violations ?? a11y }, null, 2),
        );
      }
    } catch (error) {
      problems.push(`${screen.name} ${theme}: ${error.message.split("\n")[0]}`);
    }
  }
  await browser.close();
  return problems;
}

const browser = await chromium.launch();
const first = await browser.newPage();
await login(first);
const ids = await seed(first);
await browser.close();

const results = await Promise.all(JOBS.map((job) => capture(job, ids)));
const problems = results.flat();
console.log(`${SCREENS.length} screens in ${out}`);
if (problems.length) {
  console.error(problems.join("\n"));
  process.exit(1);
}
