import { SKIP, YES_AUTO, YES_MANUAL } from "~~/shared/types/habits";
import { textOn } from "~/composables/usePalette";

export function dayFill(
  value: number | undefined,
  habit: { type: number; target_type: number; target_value: number },
  color: string,
): { backgroundColor: string; color: string } | null {
  const solid = { backgroundColor: color, color: textOn(color) };
  const tint = (percent: number) => ({
    backgroundColor: `color-mix(in srgb, ${color} ${percent}%, transparent)`,
    color: "var(--ui-text-highlighted)",
  });
  if (value === undefined) return null;

  if (habit.type === 1) {
    if (value === SKIP || value < 0) return null;
    const target = habit.target_value * 1000;
    const ratio = target > 0 ? Math.min(1, value / target) : value > 0 ? 1 : 0;
    const strength = habit.target_type === 1 ? (value <= target ? 1 : 0.25) : ratio;
    if (strength <= 0) return null;
    return strength >= 1 ? solid : tint(Math.round(20 + 35 * strength));
  }

  switch (value) {
    case YES_MANUAL:
      return solid;
    case YES_AUTO:
      return tint(45);
    case SKIP:
      return tint(18);
    default:
      return null;
  }
}

export function markedFill(
  value: number | undefined,
  habit: Parameters<typeof dayFill>[1],
  color: string,
) {
  const fill = dayFill(value, habit, color);
  return fill && value === SKIP ? { ...fill, boxShadow: `inset 0 0 0 1px ${color}` } : fill;
}
