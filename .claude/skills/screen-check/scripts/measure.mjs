import { parseArgs } from "node:util";
import { chromium, IPHONE_TELEGRAM_INSETS, login, WEB } from "../../design-panel/scripts/app.mjs";

const { values: options, positionals } = parseArgs({
  allowPositionals: true,
  options: {
    open: { type: "string", multiple: true, default: [] },
    fill: { type: "string", multiple: true, default: [] },
    tap: { type: "string", multiple: true, default: [] },
    width: { type: "string", default: "390" },
  },
});
const [path] = positionals;
if (!path) {
  throw new Error("usage: node measure.mjs <path> [--open <selector>]... [--fill '<selector> => <text>']... [--tap <selector>]... [--width 390]");
}

const width = Number(options.width);
const phone = width < 768;
const SERVER_DELAY_MS = 1500;
const LOOK_BEFORE_ANSWER_MS = 1200;
const SERVER_ERROR = {
  status: 500,
  headers: { "access-control-allow-origin": new URL(WEB).origin, "access-control-allow-credentials": "true" },
  json: { detail: "measured failure" },
};

/** Runs in the page. */
function measureStill({ telegramTop, telegramBottom }) {
  const visible = (el) => el.checkVisibility({ opacityProperty: true, visibilityProperty: true });
  const box = (...elements) => {
    const rects = elements.map((el) => el.getBoundingClientRect());
    const x = Math.min(...rects.map((r) => r.left));
    const y = Math.min(...rects.map((r) => r.top));
    const w = Math.max(...rects.map((r) => r.right)) - x;
    const h = Math.max(...rects.map((r) => r.bottom)) - y;
    return { x, y, w, h, cx: x + w / 2, cy: y + h / 2 };
  };
  const clickable = (el) =>
    el.matches('[role="radio"], [role="checkbox"], [type="radio"], [type="checkbox"]') ? [el, ...(el.labels ?? [])] : [el];
  const dialog = [...document.querySelectorAll('[role="dialog"]')].filter(visible).at(-1);
  const scope = dialog ?? document.body;
  const selector =
    'a[href], button, input, select, textarea, [role="button"], [role="switch"], [role="tab"], [role="checkbox"], [role="radio"], [role="combobox"], [role="menuitem"]';
  const nameOf = (el) =>
    (el.getAttribute("aria-label") || el.innerText || el.labels?.[0]?.innerText || el.placeholder || el.title || el.tagName)
      .trim()
      .replace(/\s+/g, " ")
      .slice(0, 60);

  const targets = [...scope.querySelectorAll(selector)]
    .filter((el) => visible(el) && !el.closest('[aria-hidden="true"]') && !el.parentElement.closest(selector))
    .filter((el) => getComputedStyle(el).display !== "inline")
    .map((el) => ({ el, name: nameOf(el) + (el.disabled ? " (disabled)" : ""), ...box(...clickable(el)) }))
    .filter((t) => t.w > 1 && t.h > 1);

  const clips = (el) => {
    if (!el) return [];
    const { overflow, position } = getComputedStyle(el);
    return [...(overflow === "visible" ? [] : [el]), ...(position === "fixed" ? [] : clips(el.parentElement))];
  };
  const tabBar = dialog ? null : [...document.querySelectorAll('nav[aria-label="Primary"]')].find((el) => getComputedStyle(el).position === "fixed" && visible(el));
  const foldFor = (el) => (tabBar && !tabBar.contains(el) ? box(tabBar).y : innerHeight);
  const inView = targets.filter((t) =>
    [{ left: 0, top: 0, right: innerWidth, bottom: foldFor(t.el) }, ...clips(t.el.parentElement).map((el) => el.getBoundingClientRect())].every(
      (r) => t.cx > r.left && t.cx < r.right && t.cy > r.top && t.cy < r.bottom,
    ),
  );
  const reach = (a, b) => {
    const dx = Math.max(b.x - a.cx, 0, a.cx - (b.x + b.w));
    const dy = Math.max(b.y - a.cy, 0, a.cy - (b.y + b.h));
    return Math.hypot(dx, dy);
  };
  const small = (t) => t.w < 24 || t.h < 24;
  const crowded = (t) =>
    inView.some((o) => o !== t && (reach(t, o) < 12 || (small(o) && Math.hypot(t.cx - o.cx, t.cy - o.cy) < 24)));
  const size = (t) => `${Math.round(t.w)}x${Math.round(t.h)}`;
  const grouped = (list) => {
    const groups = new Map();
    for (const t of list) groups.set(size(t), [...(groups.get(size(t)) ?? []), t.name]);
    return [...groups].map(([key, names]) => {
      const more = names.length > 3 ? ` and ${names.length - 3} more` : "";
      return `${key} ${names.slice(0, 3).join(" / ")}${more}`;
    });
  };

  const solid = inView.filter((t) => {
    const canvas = document.createElement("canvas").getContext("2d");
    canvas.fillStyle = getComputedStyle(t.el).backgroundColor;
    canvas.fillRect(0, 0, 1, 1);
    const [r, g, b, a] = canvas.getImageData(0, 0, 1, 1).data;
    const says = t.el.innerText.trim() || t.el.querySelector("svg, [class*='i-lucide']");
    const chosen = t.el.matches('[aria-pressed="true"], [aria-checked="true"], [aria-selected="true"], [data-state="on"]');
    return t.el.matches("a, button") && says && !chosen && a > 250 && Math.max(r, g, b) - Math.min(r, g, b) > 60;
  });

  const labels = [...scope.querySelectorAll("label[for]")]
    .map((el) => ({ name: nameOf(el), el, field: document.getElementById(el.htmlFor) }))
    .filter((l) => l.field && visible(l.el) && visible(l.field))
    .map((l) => ({ name: l.name, label: box(l.el.closest('[data-slot="wrapper"]') ?? l.el), field: box(l.field) }));
  const strayLabels = labels.filter((l) =>
    labels.some((o) => {
      const above = l.label.y - (o.field.y + o.field.h);
      return o !== l && above >= 0 && above <= l.field.y - (l.label.y + l.label.h);
    }),
  );

  return {
    scope: dialog ? "the open dialog" : "the page",
    count: inView.length,
    solid: solid.map((t) => t.name),
    tooSmall: grouped(inView.filter((t) => small(t) && crowded(t))),
    under44: grouped(inView.filter((t) => t.w < 44 || t.h < 44)),
    covered: inView
      .filter((t) => {
        const { cx, cy } = box(t.el);
        const hit = document.elementFromPoint(cx, cy);
        return t.y < telegramTop || t.y + t.h > innerHeight - telegramBottom || (hit && !t.el.contains(hit) && !hit.contains(t.el));
      })
      .map((t) => t.name),
    strayLabels: strayLabels.map((l) => l.name),
  };
}

/** Runs in the page. Records every frame until `stop`, so a change can be dated to the frame that first showed it. */
function record({ x, y }) {
  const ids = new WeakMap();
  let next = 0;
  const look = () => {
    const seen = new Map();
    for (const el of document.body.querySelectorAll("*")) {
      const text = [...el.childNodes].filter((n) => n.nodeType === 3).map((n) => n.data.trim()).join("");
      const drawn = text || el.matches("svg, img, input, textarea, [style*='background'], [aria-checked], [aria-selected]");
      if (!drawn && !(el.tagName === "SPAN" && el.className.includes?.("i-lucide"))) continue;
      const rect = el.getBoundingClientRect();
      if (!rect.width || rect.bottom < 0 || rect.top > innerHeight) continue;
      if (!el.checkVisibility({ opacityProperty: true, visibilityProperty: true })) continue;
      if (!ids.has(el)) ids.set(el, next++);
      const style = getComputedStyle(el);
      const state = el.getAttribute("aria-checked") ?? el.getAttribute("aria-selected") ?? "";
      const icon = [...el.classList].find((c) => c.startsWith("i-")) ?? "";
      seen.set(ids.get(el), {
        look: [text, el.value ?? "", state, icon, style.color, style.backgroundColor, style.opacity].join("|"),
        label: text || el.closest("[aria-label]")?.getAttribute("aria-label") || icon || el.tagName.toLowerCase(),
        x: Math.round(rect.x),
        y: Math.round(rect.y),
        away: Math.round(
          Math.hypot(Math.max(rect.x - x, 0, x - rect.right), Math.max(rect.y - y, 0, y - rect.bottom)),
        ),
      });
    }
    return seen;
  };
  const scroller = () => document.querySelector('[id^="dashboard-panel-"] [data-slot="body"]')?.scrollTop ?? scrollY;
  const frames = [];
  const before = look();
  const scrollBefore = scroller();
  let start;
  let running = true;
  addEventListener("pointerdown", () => (start = performance.now()), { capture: true, once: true });
  const tick = () => {
    if (!running) return;
    if (start !== undefined) frames.push({ at: performance.now() - start, seen: look() });
    requestAnimationFrame(tick);
  };
  requestAnimationFrame(tick);

  window.__changes = (stop) => {
    const last = frames.at(-1)?.seen ?? before;
    const changed = [];
    for (const [id, now] of last) {
      const was = before.get(id);
      if (was?.look === now.look) continue;
      const other = stop ? (look) => look !== now.look : (look) => look === was?.look;
      const lastOld = frames.findLastIndex((f) => other(f.seen.get(id)?.look));
      const first = frames[lastOld + 1];
      changed.push({ key: `${id} ${now.look}`, kind: was ? "changed" : "appeared", label: now.label.slice(0, 80), away: now.away, at: Math.round(first.at) });
    }
    const gone = [...before].filter(([id]) => !last.has(id)).map(([, was]) => was.label.slice(0, 80));
    const moved = [...last].filter(([id, now]) => {
      const was = before.get(id);
      return was && was.look === now.look && Math.hypot(was.x - now.x, was.y - now.y) > 2;
    }).length;
    if (stop) running = false;
    return { changed: changed.sort((a, b) => a.at - b.at), gone, moved, scrolled: scroller() - scrollBefore };
  };
}

async function arrive(page) {
  await page.goto(WEB + path);
  await page.waitForFunction(() => window.useNuxtApp?.().isHydrating === false);
  await page.waitForLoadState("networkidle");
  if (phone) {
    await page.evaluate((insets) => {
      for (const [name, value] of Object.entries(insets)) document.documentElement.style.setProperty(name, value);
    }, IPHONE_TELEGRAM_INSETS);
  }
  for (const selector of options.open) {
    await page.locator(selector).first().click();
    await page.waitForTimeout(500);
  }
  for (const entry of options.fill) {
    const [selector, text] = entry.split(" => ");
    await page.locator(selector).first().fill(text);
    await page.keyboard.press("Tab");
  }
}

/** The page's own requests, answered late or with an error. `/me` stays up, because without it the app shows the sign-in page. */
async function arriveWithout(page, answer) {
  let held = 0;
  await page.route("**/api/v1/**", async (route) => {
    const request = route.request();
    if (request.method() !== "GET" || new URL(request.url()).pathname.endsWith("/api/v1/me")) return route.continue();
    held += 1;
    if (answer === "failed") return route.fulfill(SERVER_ERROR);
    await new Promise((done) => setTimeout(done, SERVER_DELAY_MS));
    await route.continue().catch(() => {});
  });
  await page.goto(WEB + path);
  await page.waitForFunction(() => window.useNuxtApp?.().isHydrating === false);
  await page.waitForTimeout(answer === "failed" ? 1000 : 500);
  const text = await page.evaluate(() => {
    const parts = [document.querySelector("main") ?? document.body, ...document.querySelectorAll('[role="alert"]')];
    return parts.map((el) => el.innerText.trim().replace(/\s+/g, " ").slice(0, 400)).join(" + ");
  });
  await page.unroute("**/api/v1/**");
  return held ? `"${text}"` : "not tested, the browser asked for nothing";
}

async function tap(page, selector, answer) {
  await arrive(page);
  const target = page.locator(selector).first();
  if (await target.isDisabled()) throw new Error(`${selector} is disabled, use --fill first`);
  await target.scrollIntoViewIfNeeded();
  await target.hover();
  await page.waitForTimeout(300);
  const box = await target.boundingBox();
  const requests = [];
  let pending = 0;
  const settle = (request) => {
    if (request.url().includes("/api/v1/")) pending -= 1;
  };
  await page.route("**/api/v1/**", async (route) => {
    const request = route.request();
    pending += 1;
    requests.push(`${request.method()} ${new URL(request.url()).pathname}`);
    await new Promise((done) => setTimeout(done, SERVER_DELAY_MS));
    const fail = answer === "failed" && request.method() !== "GET";
    await (fail ? route.fulfill(SERVER_ERROR) : route.continue()).catch(() => {});
  });
  page.on("requestfinished", settle);
  page.on("requestfailed", settle);
  await page.evaluate(record, { x: box.x + box.width / 2, y: box.y + box.height / 2 });
  await target.click();
  await page.waitForTimeout(LOOK_BEFORE_ANSWER_MS);
  const early = await page.evaluate(() => window.__changes(false));
  for (let idle = 0, waited = 0; idle < 600 && waited < 8000; waited += 100) {
    await page.waitForTimeout(100);
    idle = pending ? 0 : idle + 100;
  }
  const late = await page.evaluate(() => window.__changes(true));
  page.off("requestfinished", settle);
  page.off("requestfailed", settle);
  await page.unroute("**/api/v1/**");
  return { early, late, requests };
}

const line = (label, list, none = "none") => console.log(`${label}: ${list.length ? list.join("; ") : none}`);
const describe = (c) => `${c.kind} "${c.label}" at ${c.at} ms, ${c.away}px from the tap`;

const browser = await chromium.launch();
const page = await browser.newPage({ viewport: { width, height: phone ? 844 : 800 }, timezoneId: "UTC", reducedMotion: "reduce", permissions: ["clipboard-read", "clipboard-write"] });
await login(page);
page.setDefaultTimeout(5000);
await arrive(page);
const still = await page.evaluate(measureStill, { telegramTop: phone ? 85 : 0, telegramBottom: phone ? 34 : 0 });

if (!still.count) throw new Error(`no control found in ${still.scope} at ${path}, so nothing was measured`);
console.log(`# ${path}${options.open.map((o) => ` > ${o}`).join("")} at ${width}px, measured in ${still.scope}`);
console.log(`Controls on the first screen: ${still.count}`);
line("Solid colored buttons, one at most", still.solid);
line("Under 24px and crowded, fails WCAG 2.5.8", still.tooSmall);
line("Under 44px, wrong only for a main action", still.under44);
line("Covered by something, or under Telegram's own buttons", still.covered);
line("Labels no closer to their own field than to the one above", still.strayLabels);
if (!options.open.length) {
  console.log(`While its data loads, it says: ${await arriveWithout(page, "slow")}`);
  console.log(`When its data fails to load, it says: ${await arriveWithout(page, "failed")}`);
}

for (const selector of options.tap) {
  // The failing run goes first: it changes nothing, while the other may delete what it taps.
  const failed = await tap(page, selector, "failed");
  const slow = await tap(page, selector, "slow");
  console.log(`\n## Tap ${selector}, server answers after ${SERVER_DELAY_MS} ms`);
  line("Requests", slow.requests);
  const first = slow.early.changed[0]?.at;
  console.log(`First lasting change: ${first === undefined ? "NONE before the server answered" : `${first} ms, limit 400`}`);
  line("Changed before the answer", slow.early.changed.slice(0, 8).map(describe));
  const known = new Set(slow.early.changed.map((c) => c.key));
  line("Changed only after it", slow.late.changed.filter((c) => !known.has(c.key)).slice(0, 8).map(describe));
  line("Gone at the end", slow.late.gone.slice(0, 8));
  console.log(`Other things that moved: ${slow.late.moved}. Page scrolled by ${Math.round(slow.late.scrolled)}px`);
  if (failed.requests.some((r) => !r.startsWith("GET"))) {
    line("When the save fails, the screen ends with", failed.late.changed.slice(0, 8).map(describe), "NO sign of the failure");
  }
}
await browser.close();
