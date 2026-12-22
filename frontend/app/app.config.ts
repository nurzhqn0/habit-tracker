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
    dashboardNavbar: {
      slots: {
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
