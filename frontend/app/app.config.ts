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
        root: "h-auto min-h-[calc(var(--ui-header-height)+var(--app-inset-top))] pt-[var(--app-inset-top)]",
      },
    },
    modal: {
      compoundVariants: [
        {
          // Center between the top and bottom insets, so a tall dialog keeps its Close
          // button out from under Telegram's fullscreen controls.
          scrollable: false,
          fullscreen: false,
          class: {
            content:
              "top-[calc(50%+(var(--dialog-inset-top)-var(--dialog-inset-bottom))/2)] max-h-[calc(100dvh-2rem-var(--dialog-inset-top)-var(--dialog-inset-bottom))] sm:max-h-[calc(100dvh-4rem-var(--dialog-inset-top)-var(--dialog-inset-bottom))]",
          },
        },
      ],
    },
    dashboardPanel: {
      slots: {
        // Mobile: let scrolled content clear the fixed bottom nav (+ notch inset).
        body: "pb-[calc(5rem+var(--app-inset-bottom))] lg:pb-6",
      },
    },
  },
});
