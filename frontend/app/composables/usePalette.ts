// The 20-color uhabits palette (Themes.kt color(paletteIndex)); index 8 is the default.
export const PALETTE = [
  "#D32F2F", "#E64A19", "#F57C00", "#FF8F00", "#F9A825",
  "#AFB42B", "#7CB342", "#388E3C", "#00897B", "#00ACC1",
  "#039BE5", "#1976D2", "#303F9F", "#5E35B1", "#8E24AA",
  "#D81B60", "#5D4037", "#424242", "#757575", "#9E9E9E",
] as const;

export function paletteColor(index: number): string {
  return PALETTE[index] ?? PALETTE[8]!;
}

/** A habit color as text: mixed toward the highlighted token so all 20 reach 4.5:1 in both themes. */
export function paletteText(color: string): string {
  return `color-mix(in oklab, ${color} 55%, var(--ui-text-highlighted))`;
}

function luminance(hex: string): number {
  const [r, g, b] = [1, 3, 5].map((i) => {
    const c = parseInt(hex.slice(i, i + 2), 16) / 255;
    return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * r! + 0.7152 * g! + 0.0722 * b!;
}

/** Black or white text for a solid palette color, whichever contrasts more. */
export function textOn(hex: string): "#000" | "#fff" {
  // Black wins when (L + 0.05) / 0.05 exceeds 1.05 / (L + 0.05).
  return (luminance(hex) + 0.05) ** 2 > 0.05 * 1.05 ? "#000" : "#fff";
}

const SINKS_INTO_DARK_CARD = 0.075;

export function liftDark(color: string, fill: string): string {
  return luminance(color) < SINKS_INTO_DARK_CARD ? `color-mix(in srgb, ${fill}, white var(--dot-lift, 0%))` : fill;
}
