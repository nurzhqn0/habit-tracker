<script setup lang="ts">
import type { Habit, EntryChange } from "~~/shared/types/habits";
import { apiFetch } from "~/services/api/client";
import { paletteColor } from "~/composables/usePalette";

definePageMeta({ layout: "dashboard" });

const route = useRoute();
const router = useRouter();
const toast = useToast();
const store = useHabitsStore();
const habitId = Number(route.params.id);

const {
  data,
  loading,
  refresh,
  touch,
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
} = useHabitStats(`/habits/${habitId}`);
const editOpen = ref(false);

const color = computed(() => paletteColor(habit.value?.color ?? 8));

// The habits store usually already holds the habit when navigating from the
// grid — use its name until the fetch resolves to avoid a "Habit" title flash.
const cachedName =
  store.items.find((i) => i.habit.id === habitId)?.habit.name ?? null;
const title = computed(() => habit.value?.name ?? cachedName ?? "Habit");

useHead({ title });

const frequencyLabel = computed(() => {
  if (!habit.value) return "";
  const { freq_num: num, freq_den: den } = habit.value;
  if (num === 1 && den === 1) return "Every day";
  if (num === 1 && den === 7) return "Every week";
  if (den === 7) return `${num} times per week`;
  if (num === 1 && (den === 30 || den === 31)) return "Every month";
  return `${num} times per ${den} days`;
});

async function loadAll() {
  try {
    await refresh();
  } catch {
    toast.add({ title: "Could not load habit", color: "error" });
    router.replace("/app");
  }
}

onMounted(loadAll);

function onSaved(saved?: Habit) {
  if (saved && data.value) Object.assign(data.value.habit, saved);
  touch();
  loadAll();
}

function applyChange(change: EntryChange) {
  if (data.value) data.value.heatmap.entries = change.entries;
  touch();
  store._applyChange(habitId, change);
}

const valueDate = ref<string | null>(null);
const valueInput = ref("");

async function onPickDay(date: string) {
  if (!habit.value) return;
  if (habit.value.type === 1) {
    const stored = heatmap.value?.entries?.[date];
    valueInput.value =
      stored !== undefined && stored >= 0 ? String(stored / 1000) : "";
    valueDate.value = date;
    return;
  }
  try {
    applyChange(
      await apiFetch<EntryChange>(`/habits/${habitId}/entries/${date}/toggle`, {
        method: "POST",
      }),
    );
    await refresh();
  } catch {
    toast.add({ title: "Could not save entry", color: "error" });
  }
}

async function saveValue() {
  const date = valueDate.value;
  const parsed = Number(valueInput.value);
  if (!date || !Number.isFinite(parsed) || parsed < 0) return;
  valueDate.value = null;
  try {
    applyChange(
      await apiFetch<EntryChange>(`/habits/${habitId}/entries/${date}`, {
        method: "PUT",
        body: { value: Math.round(parsed * 1000) },
      }),
    );
    await refresh();
  } catch {
    toast.add({ title: "Could not save entry", color: "error" });
  }
}

const deleteOpen = ref(false);

async function onDelete() {
  deleteOpen.value = false;
  await store.deleteHabit(habitId);
  toast.add({ title: `Deleted "${habit.value?.name}"` });
  router.replace("/app");
}

const BUCKETS = ["day", "week", "month", "quarter", "year"];
</script>

<template>
  <UDashboardPanel id="habit-detail">
    <template #header>
      <UDashboardNavbar :title="title" :toggle="false">
        <template #leading>
          <UButton
            icon="i-lucide-arrow-left"
            color="neutral"
            variant="ghost"
            to="/app"
            aria-label="Back"
          />
        </template>
        <template #right>
          <UButton
            icon="i-lucide-pencil"
            color="neutral"
            variant="ghost"
            label="Edit"
            :disabled="!habit"
            @click="
              () => {
                editOpen = true;
              }
            "
          />
          <UButton
            icon="i-lucide-trash-2"
            color="error"
            variant="ghost"
            aria-label="Delete"
            @click="
              () => {
                deleteOpen = true;
              }
            "
          />
        </template>
      </UDashboardNavbar>
    </template>

    <template #body>
      <div v-if="loading" class="flex justify-center py-16">
        <UIcon
          name="i-lucide-loader-circle"
          class="text-muted size-6 animate-spin"
        />
      </div>

      <div
        v-else-if="habit"
        class="mx-auto flex w-full max-w-4xl flex-col gap-4"
      >
        <div class="text-muted flex flex-wrap items-center gap-2 text-sm">
          <UBadge :style="{ backgroundColor: color }" class="text-white">{{
            frequencyLabel
          }}</UBadge>
          <UBadge v-if="habit.type === 1" variant="subtle">
            {{ habit.target_type === 0 ? "At least" : "At most" }}
            {{ habit.target_value }} {{ habit.unit }}
          </UBadge>
          <UBadge
            v-if="habit.reminder_hour !== null"
            variant="subtle"
            icon="i-lucide-bell"
          >
            {{ String(habit.reminder_hour).padStart(2, "0") }}:{{
              String(habit.reminder_min ?? 0).padStart(2, "0")
            }}
            <span v-if="habit.is_linked" class="ml-1 text-[10px] opacity-75">(Room)</span>
          </UBadge>
          <UBadge
            v-if="habit.is_linked"
            variant="subtle"
            color="primary"
            icon="i-lucide-link-2"
          >
            Attached to room
          </UBadge>
          <span v-if="habit.question" class="italic"
            >“{{ habit.question }}”</span
          >
        </div>

        <ChartsOverviewCard v-if="overview" :stats="overview" :color="color" />

        <UCard>
          <template #header>
            <div class="flex items-center justify-between">
              <p class="text-highlighted font-semibold">Score</p>
              <USelect
                v-model="scoreBucket"
                :items="BUCKETS"
                size="sm"
                class="w-28"
              />
            </div>
          </template>
          <ChartsScoreChart :points="scorePoints" :color="color" />
        </UCard>

        <UCard>
          <template #header>
            <div class="flex items-center justify-between gap-2">
              <p class="text-highlighted font-semibold">History</p>
              <p class="text-muted text-xs">
                {{
                  habit.type === 1
                    ? "Tap a day to edit its value"
                    : "Tap a day to toggle"
                }}
              </p>
            </div>
          </template>
          <ChartsHistoryHeatmap
            v-if="heatmap"
            :data="heatmap"
            :color="color"
            @pick="onPickDay"
          />
        </UCard>

        <div class="grid gap-4 lg:grid-cols-2">
          <UCard>
            <template #header>
              <div class="flex items-center justify-between">
                <p class="text-highlighted font-semibold">
                  {{ habit.type === 1 ? "Totals" : "Completions" }}
                </p>
                <USelect
                  v-model="barBucket"
                  :items="BUCKETS.slice(1)"
                  size="sm"
                  class="w-28"
                />
              </div>
            </template>
            <ChartsBarChart
              :bars="bars"
              :color="color"
              :is-numerical="habit.type === 1"
              :unit="habit.unit"
            />
          </UCard>

          <UCard>
            <template #header>
              <p class="text-highlighted font-semibold">Best days</p>
            </template>
            <ChartsWeekdayChart :weekdays="weekdays" :color="color" />
          </UCard>
        </div>

        <UCard>
          <template #header>
            <p class="text-highlighted font-semibold">Frequency</p>
          </template>
          <ChartsFrequencyChart
            :months="frequencyMonths"
            :color="color"
            :is-numerical="habit.type === 1"
          />
        </UCard>

        <UCard v-if="habit.type === 1">
          <template #header>
            <p class="text-highlighted font-semibold">Target</p>
          </template>
          <ChartsTargetCard
            :rows="targetRows"
            :color="color"
            :unit="habit.unit"
          />
        </UCard>

        <UCard>
          <template #header>
            <p class="text-highlighted font-semibold">Best streaks</p>
          </template>
          <ChartsStreakChart :streaks="streaks" :color="color" />
        </UCard>

        <UCard v-if="notes.length">
          <template #header>
            <p class="text-highlighted font-semibold">Notes</p>
          </template>
          <ul class="flex flex-col gap-2">
            <li
              v-for="note in notes"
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

        <p v-if="habit.description" class="text-muted px-1 text-sm">
          {{ habit.description }}
        </p>
      </div>

      <HabitFormModal
        v-model:open="editOpen"
        :habit="habit ?? undefined"
        @saved="onSaved"
      />

      <UModal
        :open="valueDate !== null"
        :title="valueDate ?? ''"
        description="Set the value for this day."
        @update:open="
          (open: boolean) => {
            if (!open) valueDate = null;
          }
        "
      >
        <template #body>
          <form class="flex items-center gap-2" @submit.prevent="saveValue">
            <UInput
              v-model="valueInput"
              type="number"
              step="any"
              min="0"
              autofocus
              :placeholder="`0 ${habit?.unit ?? ''}`"
              class="flex-1"
            />
            <span v-if="habit?.unit" class="text-muted text-xs">{{
              habit.unit
            }}</span>
            <UButton type="submit" icon="i-lucide-check" label="Save" />
          </form>
        </template>
      </UModal>

      <UModal
        v-model:open="deleteOpen"
        :title="`Delete “${habit?.name}”?`"
        description="All its entries will be removed. This cannot be undone."
      >
        <template #footer>
          <div class="flex w-full justify-end gap-2">
            <UButton
              label="Cancel"
              color="neutral"
              variant="ghost"
              @click="
                () => {
                  deleteOpen = true;
                }
              "
            />
            <UButton
              label="Delete"
              color="error"
              icon="i-lucide-trash-2"
              @click="onDelete"
            />
          </div>
        </template>
      </UModal>
    </template>
  </UDashboardPanel>
</template>
