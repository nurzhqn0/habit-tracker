<script setup lang="ts">
import { paletteColor } from "~/composables/usePalette";

const props = defineProps<{
  stats: ReturnType<typeof useHabitStats>;
}>();

const s = reactive(props.stats);

const color = computed(() => paletteColor(s.habit?.color ?? 8));

const frequencyLabel = computed(() => {
  if (!s.habit) return "";
  const { freq_num: num, freq_den: den } = s.habit;
  if (num === 1 && den === 1) return "Every day";
  if (num === 1 && den === 7) return "Every week";
  if (den === 7) return `${num} times per week`;
  if (num === 1 && (den === 30 || den === 31)) return "Every month";
  return `${num} times per ${den} days`;
});

const BUCKETS = ["day", "week", "month", "quarter", "year"];
</script>

<template>
  <div v-if="s.habit" class="mx-auto flex w-full max-w-4xl flex-col gap-4">
    <div class="text-muted flex flex-wrap items-center gap-2 text-sm">
      <UBadge :style="{ backgroundColor: color }" class="text-white">{{
        frequencyLabel
      }}</UBadge>
      <UBadge v-if="s.habit.type === 1" variant="subtle">
        {{ s.habit.target_type === 0 ? "At least" : "At most" }}
        {{ s.habit.target_value }} {{ s.habit.unit }}
      </UBadge>
      <span v-if="s.habit.question" class="italic"
        >“{{ s.habit.question }}”</span
      >
    </div>

    <ChartsOverviewCard v-if="s.overview" :stats="s.overview" :color="color" />

    <UCard>
      <template #header>
        <div class="flex items-center justify-between">
          <p class="text-highlighted font-semibold">Score</p>
          <USelect
            v-model="s.scoreBucket"
            :items="BUCKETS"
            size="sm"
            class="w-28"
          />
        </div>
      </template>
      <ChartsScoreChart :points="s.scorePoints" :color="color" />
    </UCard>

    <UCard>
      <template #header>
        <p class="text-highlighted font-semibold">History</p>
      </template>
      <ChartsHistoryHeatmap v-if="s.heatmap" :data="s.heatmap" :color="color" />
    </UCard>

    <div class="grid gap-4 lg:grid-cols-2">
      <UCard>
        <template #header>
          <div class="flex items-center justify-between">
            <p class="text-highlighted font-semibold">
              {{ s.habit.type === 1 ? "Totals" : "Completions" }}
            </p>
            <USelect
              v-model="s.barBucket"
              :items="BUCKETS.slice(1)"
              size="sm"
              class="w-28"
            />
          </div>
        </template>
        <ChartsBarChart
          :bars="s.bars"
          :color="color"
          :is-numerical="s.habit.type === 1"
          :unit="s.habit.unit"
        />
      </UCard>

      <UCard>
        <template #header>
          <p class="text-highlighted font-semibold">Best days</p>
        </template>
        <ChartsWeekdayChart :weekdays="s.weekdays" :color="color" />
      </UCard>
    </div>

    <UCard>
      <template #header>
        <p class="text-highlighted font-semibold">Frequency</p>
      </template>
      <ChartsFrequencyChart
        :months="s.frequencyMonths"
        :color="color"
        :is-numerical="s.habit.type === 1"
      />
    </UCard>

    <UCard v-if="s.habit.type === 1">
      <template #header>
        <p class="text-highlighted font-semibold">Target</p>
      </template>
      <ChartsTargetCard
        :rows="s.targetRows"
        :color="color"
        :unit="s.habit.unit"
      />
    </UCard>

    <UCard>
      <template #header>
        <p class="text-highlighted font-semibold">Best streaks</p>
      </template>
      <ChartsStreakChart :streaks="s.streaks" :color="color" />
    </UCard>

    <UCard v-if="s.notes.length">
      <template #header>
        <p class="text-highlighted font-semibold">Notes</p>
      </template>
      <ul class="flex flex-col gap-2">
        <li
          v-for="note in s.notes"
          :key="note.date"
          class="flex gap-3 text-sm"
        >
          <span class="text-dimmed shrink-0 tabular-nums">{{
            note.date
          }}</span>
          <span class="text-default">{{ note.notes }}</span>
        </li>
      </ul>
    </UCard>

    <p v-if="s.habit.description" class="text-muted px-1 text-sm">
      {{ s.habit.description }}
    </p>
  </div>
</template>
