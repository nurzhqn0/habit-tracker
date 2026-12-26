<script setup lang="ts">
import { UNKNOWN } from "~~/shared/types/habits";
import type { HabitItem } from "~/stores/habits";
import { dayOfMonth, shiftDateKey, toDateKey, weekdayShort, weekPosition } from "~/composables/useDates";
import { paletteColor } from "~/composables/usePalette";

const props = defineProps<{ item: HabitItem; today: string; firstWeekday: number }>();
const emit = defineEmits<{ toggle: [date: string]; save: [date: string, value: number]; closed: [] }>();

const store = useHabitsStore();
const open = ref(true);

const first = ref(`${props.today.slice(0, 7)}-01`);
const monthDate = (offset: number) => {
  const [year, month] = first.value.split("-").map(Number);
  return new Date(year!, month! - 1 + offset, 1);
};
const title = computed(() => monthDate(0).toLocaleDateString(undefined, { month: "long", year: "numeric" }));
const next = computed(() => toDateKey(monthDate(1)));
const dates = computed(() => {
  const result: string[] = [];
  for (let date = first.value; date < next.value; date = shiftDateKey(date, 1)) result.push(date);
  return result;
});
const blanks = computed(() => weekPosition(first.value, props.firstWeekday));
const weekdays = computed(() =>
  Array.from({ length: 7 }, (_, i) => weekdayShort(shiftDateKey(first.value, i - blanks.value))),
);

const knownFrom = computed(() => (props.item.hasFullHistory ? "" : store.from));
const missing = computed(() => first.value < knownFrom.value);
const failed = ref(false);

const recorded = (date: string) => (props.item.entries[date] ?? UNKNOWN) >= 0;

async function loadHistory() {
  failed.value = false;
  try {
    await store.loadHistory(props.item.habit.id);
  } catch {
    failed.value = true;
  }
}

watch(missing, (isMissing) => isMissing && loadHistory(), { immediate: true });

const TODAY_RING = "after:pointer-events-none after:absolute after:-inset-[3px] after:border-2 after:border-(--habit)";
const shape = computed(() =>
  props.item.habit.type === 1
    ? { day: "h-11! w-full! rounded-lg!", ring: "after:rounded-[11px]" }
    : { day: "size-10! rounded-full! max-[359px]:size-9!", ring: "after:rounded-full" },
);
</script>

<template>
  <UModal
    v-model:open="open"
    :title="item.habit.name"
    :description="item.habit.type === 1 ? 'Tap a day to edit its value' : 'Tap a day to toggle'"
    :ui="{ content: 'sm:max-w-md', wrapper: 'min-w-0 pe-8', title: 'line-clamp-2 break-words' }"
    @after:leave="emit('closed')"
  >
    <template #body>
      <div class="flex items-center justify-between">
        <UButton
          icon="i-lucide-chevron-left"
          color="neutral"
          variant="ghost"
          size="xl"
          aria-label="Previous month"
          @click="first = toDateKey(monthDate(-1))"
        />
        <p class="text-highlighted font-medium" aria-live="polite">{{ title }}</p>
        <UButton
          icon="i-lucide-chevron-right"
          color="neutral"
          variant="ghost"
          size="xl"
          aria-label="Next month"
          :aria-disabled="next > today"
          @click="first = next > today ? first : next"
        />
      </div>

      <div class="mt-2 grid grid-cols-7 text-center">
        <span v-for="weekday in weekdays" :key="weekday" class="text-muted text-xs">{{ weekday }}</span>
      </div>

      <div class="mt-2 min-h-71">
        <div v-if="missing && failed" class="flex flex-col items-center gap-4 pt-20 text-center">
          <p class="text-highlighted font-medium">Could not load these days</p>
          <UButton label="Try again" variant="subtle" @click="loadHistory" />
        </div>
        <div
          v-else
          class="grid auto-rows-11 grid-cols-7 place-items-center gap-1"
          :style="{ '--habit': paletteColor(item.habit.color) }"
          :aria-busy="missing"
        >
          <span v-if="blanks" :style="{ gridColumn: `span ${blanks}` }" />
          <template v-for="date in dates" :key="date">
            <button
              v-if="date > today || date < knownFrom"
              type="button"
              disabled
              :data-date="date"
              :aria-label="`${item.habit.name}, ${date}${date > today ? '' : ': loading'}`"
              class="text-dimmed text-sm tabular-nums"
              :class="[shape.day, date > today ? 'opacity-50' : 'bg-elevated animate-pulse']"
            >
              {{ dayOfMonth(date) }}
            </button>
            <HabitDayButton
              v-else
              :habit="item.habit"
              :date="date"
              :value="item.entries[date]"
              :data-date="date"
              :aria-current="date === today ? 'date' : undefined"
              class="relative text-sm! leading-tight"
              :class="[shape.day, date === today && [TODAY_RING, shape.ring]]"
              @toggle="emit('toggle', date)"
              @save="(value) => emit('save', date, value)"
            >
              <template #default="{ label }">
                <span :class="{ 'text-default': !recorded(date) }">
                  {{ dayOfMonth(date) }}
                  <span v-if="label && recorded(date)" class="block text-[11px]">{{ label }}</span>
                </span>
              </template>
            </HabitDayButton>
          </template>
        </div>
      </div>
    </template>
  </UModal>
</template>
