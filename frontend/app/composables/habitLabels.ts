import type { Habit } from "~~/shared/types/habits";

export const BUCKETS = [
  { label: "Day", value: "day" },
  { label: "Week", value: "week" },
  { label: "Month", value: "month" },
  { label: "Quarter", value: "quarter" },
  { label: "Year", value: "year" },
];

export function frequencyLabel({ freq_num: num, freq_den: den }: Pick<Habit, "freq_num" | "freq_den">): string {
  if (num === 1 && den === 1) return "Every day";
  if (num === 1 && den === 7) return "Every week";
  if (den === 7) return `${num} times per week`;
  if (num === 1 && (den === 30 || den === 31)) return "Every month";
  return `${num} times per ${den} days`;
}

export function formatStreak(streak: number, { freq_den: den }: Pick<Habit, "freq_den">): string {
  if (streak <= 0) return "";
  const unit = den === 7 ? "week" : den >= 30 ? "month" : "day";
  return `${streak} ${streak === 1 ? unit : `${unit}s`}`;
}
