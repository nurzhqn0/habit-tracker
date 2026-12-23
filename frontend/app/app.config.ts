export default defineAppConfig({
  ui: {
    colors: {
      primary: "emerald",
      neutral: "stone",
    },
    avatar: {
      variants: {
        // Initials: text-muted on bg-elevated is under 4.5:1.
        color: { neutral: { fallback: "text-toned" } },
      },
    },
    badge: {
      variants: {
        // The default 10px is too small to read.
        size: { sm: { base: "text-[11px]/3" } },
      },
    },
    toast: {
      // The default 20px Close button is under the 24px minimum target.
      slots: { close: "p-0.5" },
    },
    // Placeholders: the dimmed default is under 4.5:1.
    input: { slots: { base: "placeholder:text-muted" } },
    inputNumber: { slots: { base: "placeholder:text-muted" } },
    textarea: { slots: { base: "placeholder:text-muted" } },
    switch: {
      // The default shadow-lg spills under the track as a grey smudge.
      slots: { thumb: "shadow-sm" },
    },
    dashboardNavbar: {
      slots: {
        // A flex box draws no ellipsis for its loose text.
        title: "block",
        // Grow the header by the top inset so the app bg fills the notch /
        // Telegram fullscreen controls and the title row sits clear below them.
        root: "h-auto min-h-(--ui-header-height) pt-[var(--app-inset-top)]",
      },
    },
    dashboardPanel: {
      slots: {
        // Mobile: let scrolled content clear the fixed bottom nav (+ notch inset).
        body: "pb-[calc(5rem+var(--app-inset-bottom))] lg:pb-6",
      },
    },
  },
});
