<script setup lang="ts">
import { NO, UNKNOWN, type HabitOverviewItem } from "~~/shared/types/habits";
import { liftDark, paletteColor, paletteText } from "~/composables/usePalette";

const props = defineProps<{
  item: HabitOverviewItem;
  dates: string[];
  today: string;
  showQuestionMarks: boolean;
}>();

const emit = defineEmits<{ toggle: []; save: [value: number]; calendar: [] }>();

const color = computed(() => paletteColor(props.item.habit.color));

function dotStyle(date: string) {
  if (date > props.today) return { visibility: "hidden" as const };
  const fill = markedFill(props.item.entries[date], props.item.habit, color.value);
  return fill && { ...fill, backgroundColor: liftDark(color.value, fill.backgroundColor) };
}

const todayMark = computed(() => {
  const value = props.item.entries[props.today] ?? UNKNOWN;
  if (props.item.habit.type === 1) return value >= 0 ? null : "i-lucide-plus";
  if (value === NO) return "i-lucide-x";
  if (value >= 0) return null;
  return props.showQuestionMarks ? "i-lucide-circle-help" : "i-lucide-check";
});
</script>

<template>
  <li
    data-testid="habit-card"
    class="border-default flex min-w-0 flex-col justify-between gap-3 rounded-lg border p-3"
  >
    <div class="flex items-center gap-3">
      <NuxtLink
        :to="`/app/habits/${item.habit.id}`"
        class="flex min-h-11 min-w-0 flex-1 items-center gap-2.5"
      >
        <HabitScoreRing :score="item.score" :color="color" />
        <div class="min-w-0 flex-1">
          <h2 class="truncate text-sm font-medium" :style="{ color: paletteText(color) }">
            {{ item.habit.name }}
          </h2>
          <p v-if="item.habit.description" class="text-muted truncate text-xs">
            {{ item.habit.description }}
          </p>
          <HabitMeta :item="item" class="mt-0.5" />
        </div>
      </NuxtLink>
      <HabitDayButton
        :habit="item.habit"
        :date="today"
        :value="item.entries[today]"
        :show-question-marks="showQuestionMarks"
        data-testid="today-button"
        class="bg-accented dark:bg-elevated size-11! shrink-0 rounded-lg! *:opacity-100!"
        @toggle="emit('toggle')"
        @save="(value) => emit('save', value)"
      >
        <template v-if="todayMark" #default>
          <UIcon :name="todayMark" class="text-muted size-5" />
        </template>
      </HabitDayButton>
    </div>

    <button
      type="button"
      class="focus-visible:outline-primary grid grid-flow-col grid-rows-7 gap-[3px] rounded-sm outline-offset-4 focus-visible:outline-2 dark:[--dot-lift:15%]"
      :aria-label="`Open calendar for ${item.habit.name}`"
      @click="emit('calendar')"
    >
      <span
        v-for="date in dates"
        :key="date"
        :data-date="date"
        class="bg-accented dark:bg-elevated aspect-square rounded-[3px]"
        :style="dotStyle(date)"
      />
    </button>
  </li>
</template>
