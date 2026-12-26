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
  scorePoints: { date: string; value: number }[];
  bars: { date: string; value: number }[];
  targetRows: { period: string; actual: number; target: number }[];
  scoreBucket: ScoreBucket;
  barBucket: BarBucket;
}

interface StatsBundle {
  overview: HabitStats["overview"];
  scores: HabitStats["scorePoints"];
  history: HabitStats["heatmap"];
  bar: HabitStats["bars"];
  weekdays: HabitStats["weekdays"];
  frequency: HabitStats["frequencyMonths"];
  streaks: HabitStats["streaks"];
  target: HabitStats["targetRows"];
  notes: HabitStats["notes"];
}

async function fetchBundle(base: string, scoreBucket: ScoreBucket, barBucket: BarBucket) {
  const bundle = await apiFetch<StatsBundle>(`${base}/stats/all`, {
    query: { score_bucket: scoreBucket, bar_bucket: barBucket },
  });
  return {
    overview: bundle.overview,
    heatmap: bundle.history,
    weekdays: bundle.weekdays,
    frequencyMonths: bundle.frequency,
    streaks: bundle.streaks,
    notes: bundle.notes,
    scorePoints: bundle.scores,
    bars: bundle.bar,
    targetRows: bundle.target,
    scoreBucket,
    barBucket,
  };
}

async function fetchStats(
  base: string,
  scoreBucket: ScoreBucket,
  barBucket: BarBucket,
): Promise<HabitStats> {
  const [habit, bundle] = await Promise.all([
    apiFetch<Habit>(base),
    fetchBundle(base, scoreBucket, barBucket),
  ]);
  return { habit, ...bundle };
}

/** Everything a habit detail page shows, cached by the habit's API path. One
 *  stats request fills it. A bucket change refetches it through the cache's
 *  write rule, so a slower, older response never replaces a newer one. */
export function useHabitStats(base: string, amend?: (entries: Record<string, number>) => void) {
  const key = `stats:${base}`;
  const cached = useCacheStore().get<HabitStats>(key);
  const scoreBucket = ref<ScoreBucket>(cached?.scoreBucket ?? "day");
  const barBucket = ref<BarBucket>(cached?.barBucket ?? "week");

  const { data, loading, refresh, touch } = useCached(key, async () => {
    const stats = await fetchStats(base, scoreBucket.value, barBucket.value);
    amend?.(stats.heatmap.entries);
    return stats;
  });

  watch([scoreBucket, barBucket], () => refresh());

  return {
    data,
    loading,
    refresh,
    touch,
    scoreBucket,
    barBucket,
    habit: computed(() => data.value?.habit ?? null),
    overview: computed(() => data.value?.overview ?? null),
    heatmap: computed(() => data.value?.heatmap ?? null),
    weekdays: computed(() => data.value?.weekdays ?? []),
    frequencyMonths: computed(() => data.value?.frequencyMonths ?? []),
    streaks: computed(() => data.value?.streaks ?? []),
    notes: computed(() => data.value?.notes ?? []),
    scorePoints: computed(() => data.value?.scorePoints ?? []),
    bars: computed(() => data.value?.bars ?? []),
    targetRows: computed(() => data.value?.targetRows ?? []),
  };
}
