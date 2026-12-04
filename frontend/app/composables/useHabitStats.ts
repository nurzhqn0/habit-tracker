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

async function fetchStats(
  base: string,
  scoreBucket: ScoreBucket,
  barBucket: BarBucket,
): Promise<HabitStats> {
  const [habit, overview, heatmap, weekdays, frequencyMonths, streaks, notes, scorePoints, bars] =
    await Promise.all([
      apiFetch<Habit>(base),
      apiFetch<HabitStats["overview"]>(`${base}/stats/overview`),
      apiFetch<HabitStats["heatmap"]>(`${base}/stats/history`),
      apiFetch<HabitStats["weekdays"]>(`${base}/stats/weekdays`),
      apiFetch<HabitStats["frequencyMonths"]>(`${base}/stats/frequency`),
      apiFetch<HabitStats["streaks"]>(`${base}/stats/streaks`),
      apiFetch<HabitStats["notes"]>(`${base}/stats/notes`),
      apiFetch<HabitStats["scorePoints"]>(`${base}/stats/scores`, {
        query: { bucket: scoreBucket },
      }),
      apiFetch<HabitStats["bars"]>(`${base}/stats/bar`, { query: { bucket: barBucket } }),
    ]);
  const targetRows =
    habit.type === 1 ? await apiFetch<HabitStats["targetRows"]>(`${base}/stats/target`) : [];
  return {
    habit,
    overview,
    heatmap,
    weekdays,
    frequencyMonths,
    streaks,
    notes,
    scorePoints,
    bars,
    targetRows,
    scoreBucket,
    barBucket,
  };
}

/** Everything a habit detail page shows, cached by the habit's API path. */
export function useHabitStats(base: string) {
  const key = `stats:${base}`;
  const cache = useCacheStore();
  const cached = cache.get<HabitStats>(key);
  const scoreBucket = ref<ScoreBucket>(cached?.scoreBucket ?? "day");
  const barBucket = ref<BarBucket>(cached?.barBucket ?? "week");

  const { data, loading, refresh, touch } = useCached(key, () =>
    fetchStats(base, scoreBucket.value, barBucket.value),
  );

  watch(scoreBucket, async (bucket) => {
    const session = cache.session();
    const scorePoints = await apiFetch<HabitStats["scorePoints"]>(`${base}/stats/scores`, {
      query: { bucket },
    });
    if (cache.session() !== session || scoreBucket.value !== bucket || !data.value) return;
    Object.assign(data.value, { scorePoints, scoreBucket: bucket });
    touch();
  });
  watch(barBucket, async (bucket) => {
    const session = cache.session();
    const bars = await apiFetch<HabitStats["bars"]>(`${base}/stats/bar`, { query: { bucket } });
    if (cache.session() !== session || barBucket.value !== bucket || !data.value) return;
    Object.assign(data.value, { bars, barBucket: bucket });
    touch();
  });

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
