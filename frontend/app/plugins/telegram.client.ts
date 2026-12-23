// Telegram Mini App integration. When the frontend is opened inside Telegram,
// the injected WebApp SDK carries a signed `initData`; we verify it on the
// backend to sign the user in, and adopt Telegram's theme + native chrome.

function loadSdk(): Promise<void> {
  return new Promise((resolve) => {
    if (window.Telegram?.WebApp) return resolve();
    const timer = setTimeout(() => resolve(), 2500);
    const script = document.createElement("script");
    script.src = "/telegram-web-app.js";
    script.async = true;
    script.onload = () => {
      clearTimeout(timer);
      resolve();
    };
    script.onerror = () => {
      clearTimeout(timer);
      resolve();
    };
    document.head.appendChild(script);
  });
}

export default defineNuxtPlugin(async () => {
  try {
    await loadSdk();
  } catch {
    return; // Not reachable / blocked — behave as a normal web app.
  }

  const wa = window.Telegram?.WebApp;
  if (!wa) return;

  // Signal Telegram immediately to dismiss the native loading spinner!
  try {
    wa.ready();
    wa.expand?.();
    wa.disableVerticalSwipes?.();
    wa.enableClosingConfirmation?.();
  } catch (e) {
    console.warn("Telegram WebApp init:", e);
  }

  // Fullscreen on mobile only (Bot API 8.0+). Desktop/web are unsupported.
  try {
    const MOBILE = new Set(["ios", "android"]);
    if (wa.isVersionAtLeast?.("8.0") && MOBILE.has(wa.platform ?? "")) {
      wa.requestFullscreen?.();
    }
  } catch {}

  // The SDK defines window.Telegram.WebApp in any browser; only initData means Telegram.
  if (!wa.initData) return; // Opened outside Telegram bot context — nothing native to auth.

  // Set after hydration: the server renders with false, and the first client render has to match it.
  const { isMiniApp, parentPath } = useTelegram();
  useNuxtApp().hooks.hookOnce("app:suspense:resolve", () => {
    isMiniApp.value = true;
  });

  // Paint Telegram's native chrome to match the app's resolved theme. The
  // theme itself follows the user's saved preference (applied by the dashboard
  // layout) — Telegram's own scheme must not override the user's choice. These
  // hexes mirror --ui-bg (see assets/css/main.css) for light and dark.
  const colorMode = useColorMode();
  const paintChrome = () => {
    const bg = colorMode.value === "dark" ? "#1c1917" : "#fbfbfa";
    wa.setBackgroundColor?.(bg);
    wa.setHeaderColor?.(bg);
  };
  watch(() => colorMode.value, paintChrome, { immediate: true });

  // Sign in with initData if opened in Telegram Mini App.
  const auth = useAuthStore();
  if (wa.initData) {
    try {
      await auth.loginWithTelegramMiniApp(wa.initData);
    } catch (e) {
      console.warn("Telegram Mini App auth failed:", e);
      if (!auth.isLoggedIn) {
        await auth.restore();
      }
    }
  } else if (!auth.isLoggedIn) {
    await auth.restore();
  }

  const router = useRouter();

  // No marketing landing inside Telegram — go straight to the app.
  // Handle deep links: startapp=join_{code} navigates to the room join page.
  // Navigating here (during plugin init) races Nuxt's initial navigation and
  // is silently dropped, so defer to app:mounted when the router is free.
  if (auth.isLoggedIn) {
    const startParam = wa.initDataUnsafe?.start_param;
    const target = startParam?.startsWith("join_")
      ? `/app/rooms/join/${startParam.slice(5)}`
      : (friendInviteTarget(startParam) ??
        (startParam === "friends" ? "/app/profile" : useRoute().path === "/" ? "/app" : null));
    if (target) {
      useNuxtApp().hooks.hookOnce("app:mounted", () => {
        navigateTo(target);
      });
    }
  }
  // Native back button: shown on any nested /app page, hidden on the roots.
  // It leads to the parent page, as the arrow does in a browser. The history cannot be trusted:
  // it is empty for a page opened directly, and holds the same page twice after a redirect to it.
  const back = () => navigateTo(parentPath.value ?? "/app", { replace: true });
  wa.BackButton.onClick(back);
  const ROOTS = new Set(["/app", "/app/rooms", "/app/profile", "/app/settings", "/"]);
  const syncBackButton = (path: string) => {
    if (path.startsWith("/app") && !ROOTS.has(path)) wa.BackButton.show();
    else wa.BackButton.hide();
  };
  syncBackButton(useRoute().path);
  router.afterEach((to, from, failure) => {
    if (failure) return; // Cancelled, so the page on screen stays.
    if (to.path !== from.path) parentPath.value = null;
    syncBackButton(to.path);
  });
});
