import type { Habit } from "~~/shared/types/habits";
import { apiFetch } from "~/services/api/client";

type ScoreBucket = "day" | "week" | "month" | "quarter" | "year";
type BarBucket = "week" | "month" | "quarter" | "year";

interface HabitStats {
  habit: Habit;
  overview: any;
  heatmap: any;
  weekdays: { weekday: number; value: number }[];
  frequencyMonths: { month: string; weekdays: number[] }[];
  streaks: { start: string; end: string; length: number }[];
  notes: { date: string; value: number; notes: string }[];
  targetRows: { period: string; actual: number; target: number }[];
}

interface Series<B> {
  bucket: B;
  points: { date: string; value: number }[];
}

async function fetchStats(base: string): Promise<HabitStats> {
  const [habit, overview, heatmap, weekdays, frequencyMonths, streaks, notes] = await Promise.all([
    apiFetch<Habit>(base),
    apiFetch<HabitStats["overview"]>(`${base}/stats/overview`),
    apiFetch<HabitStats["heatmap"]>(`${base}/stats/history`),
    apiFetch<HabitStats["weekdays"]>(`${base}/stats/weekdays`),
    apiFetch<HabitStats["frequencyMonths"]>(`${base}/stats/frequency`),
    apiFetch<HabitStats["streaks"]>(`${base}/stats/streaks`),
    apiFetch<HabitStats["notes"]>(`${base}/stats/notes`),
  ]);
  const targetRows =
    habit.type === 1 ? await apiFetch<HabitStats["targetRows"]>(`${base}/stats/target`) : [];
  return { habit, overview, heatmap, weekdays, frequencyMonths, streaks, notes, targetRows };
}

async function fetchSeries<B extends string>(
  base: string,
  path: "scores" | "bar",
  bucket: B,
): Promise<Series<B>> {
  return { bucket, points: await apiFetch(`${base}/stats/${path}`, { query: { bucket } }) };
}

/** Everything a habit detail page shows. The score and bar charts are cached
 *  under their own keys, so changing a bucket never replaces the rest. */
export function useHabitStats(base: string) {
  const key = `stats:${base}`;
  const cache = useCacheStore();
  const scoreBucket = ref<ScoreBucket>(
    cache.get<Series<ScoreBucket>>(`${key}/scores`)?.bucket ?? "day",
  );
  const barBucket = ref<BarBucket>(cache.get<Series<BarBucket>>(`${key}/bars`)?.bucket ?? "week");

  const stats = useCached(key, () => fetchStats(base));
  const scores = useCached(`${key}/scores`, () => fetchSeries(base, "scores", scoreBucket.value));
  const bars = useCached(`${key}/bars`, () => fetchSeries(base, "bar", barBucket.value));

  watch(scoreBucket, () => scores.refresh());
  watch(barBucket, () => bars.refresh());

  async function refresh() {
    const [result] = await Promise.all([stats.refresh(), scores.refresh(), bars.refresh()]);
    return result;
  }

  return {
    data: stats.data,
    loading: computed(() => stats.loading.value || scores.loading.value || bars.loading.value),
    refresh,
    touch: stats.touch,
    scoreBucket,
    barBucket,
    habit: computed(() => stats.data.value?.habit ?? null),
    overview: computed(() => stats.data.value?.overview ?? null),
    heatmap: computed(() => stats.data.value?.heatmap ?? null),
    weekdays: computed(() => stats.data.value?.weekdays ?? []),
    frequencyMonths: computed(() => stats.data.value?.frequencyMonths ?? []),
    streaks: computed(() => stats.data.value?.streaks ?? []),
    notes: computed(() => stats.data.value?.notes ?? []),
    scorePoints: computed(() => scores.data.value?.points ?? []),
    bars: computed(() => bars.data.value?.points ?? []),
    targetRows: computed(() => stats.data.value?.targetRows ?? []),
  };
}
