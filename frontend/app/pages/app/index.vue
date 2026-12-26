<script setup lang="ts">
import draggable from "vuedraggable";
import type { DropdownMenuItem } from "@nuxt/ui";
import type { Habit, HabitOverviewItem } from "~~/shared/types/habits";
import {
  lastNDateKeys,
  shiftDateKey,
  todayKey,
  weekColumns,
  weekdayShort,
  dayOfMonth,
} from "~/composables/useDates";
import { paletteColor, paletteText } from "~/composables/usePalette";

definePageMeta({ layout: "dashboard" });
useHead({ title: "Habits" });

const auth = useAuthStore();
const store = useHabitsStore();
const toast = useToast();

const { prefs, load: loadPrefs, save: savePrefs } = usePreferences();
const prefsFailed = ref(false);
const viewReady = computed(() => prefs.value !== null || prefsFailed.value);
const pickedThisVisit = ref<"table" | "cards" | null>(null);
const view = computed(() => pickedThisVisit.value ?? prefs.value?.habits_view ?? "table");
const choosing = computed(() => prefs.value?.habits_view === null && pickedThisVisit.value === null);

async function pickView(next: "table" | "cards") {
  pickedThisVisit.value = next;
  try {
    await savePrefs({ habits_view: next });
  } catch {
    toast.add({ title: "Could not save your view", color: "error" });
  }
}

const period = ref<"week" | "month">("week");
const periodItems = [
  { label: "Week", value: "week" },
  { label: "Month", value: "month" },
];
const dayCount = computed(() => (period.value === "week" ? 7 : 31));
const today = ref(todayKey());
const days = computed(() => lastNDateKeys(dayCount.value, today.value)); // newest first
const firstWeekday = computed(() => prefs.value?.first_weekday ?? 0);
const LOADED_WEEKS = 26;
const cardDates = computed(() => weekColumns(today.value, firstWeekday.value, LOADED_WEEKS).flat());

function syncToday() {
  today.value = todayKey();
}
onMounted(() => document.addEventListener("visibilitychange", syncToday));
onUnmounted(() => document.removeEventListener("visibilitychange", syncToday));

const listTop = useState("habits-list-top", () => 0);
const listScroller = () => document.querySelector('[id^="dashboard-panel-"] [data-slot="body"]');
onBeforeRouteLeave((to) => {
  listTop.value = to.path.startsWith("/app/habits/") ? (listScroller()?.scrollTop ?? 0) : 0;
});
onMounted(async () => {
  await nextTick();
  listScroller()?.scrollTo({ top: listTop.value });
});

const calendarHabit = ref<number | null>(null);
const calendarItem = computed(() => store.items.find((i) => i.habit.id === calendarHabit.value));

const formOpen = ref(false);
const editing = ref<Habit | undefined>();
const deleting = ref<Habit | null>(null);

async function confirmDelete() {
  const habit = deleting.value;
  if (!habit) return;
  deleting.value = null;
  try {
    await store.deleteHabit(habit.id);
  } catch {
    toast.add({ title: "Could not delete habit", color: "error" });
  }
}

const loadFailed = ref(false);

async function load() {
  loadFailed.value = false;
  try {
    await store.loadOverview(shiftDateKey(today.value, 1 - LOADED_WEEKS * 7), today.value);
  } catch (error) {
    loadFailed.value = true;
    throw error;
  }
}

async function fetchAppData() {
  prefsFailed.value = false;
  await Promise.all([
    loadPrefs().then((loaded) => {
      prefsFailed.value = loaded === null;
    }),
    load().catch(() =>
      toast.add({ title: "Could not load habits", color: "error" }),
    ),
  ]);
}

onMounted(() => {
  if (auth.isLoggedIn) fetchAppData();
});

watch(
  () => auth.isLoggedIn,
  (loggedIn) => {
    pickedThisVisit.value = null;
    calendarHabit.value = null;
    if (loggedIn) fetchAppData();
  },
);

watch(today, () => {
  if (!auth.isLoggedIn) return;
  load().catch(() =>
    toast.add({ title: "Could not load habits", color: "error" }),
  );
});

const sortItems = computed<DropdownMenuItem[]>(() =>
  (
    [
      ["manual", "Manual order", "i-lucide-grip-vertical"],
      ["name", "By name", "i-lucide-arrow-down-a-z"],
      ["color", "By color", "i-lucide-palette"],
      ["score", "By strength", "i-lucide-trending-up"],
      ["status", "By today's status", "i-lucide-circle-check"],
    ] as const
  ).map(([value, label, icon]) => ({
    label,
    icon,
    type: "checkbox" as const,
    checked: store.sort === value,
    onSelect: async () => {
      store.sort = value;
      await load();
    },
  })),
);

async function onToggle(item: HabitOverviewItem, date: string) {
  try {
    await store.toggle(item.habit.id, date);
  } catch {
    toast.add({ title: "Could not save entry", color: "error" });
  }
}

async function onSetValue(
  item: HabitOverviewItem,
  date: string,
  value: number,
) {
  try {
    await store.setValue(item.habit.id, date, value);
  } catch {
    toast.add({ title: "Could not save entry", color: "error" });
  }
}

function openCreate() {
  formOpen.value = true;
  editing.value = undefined;
}

function openEdit(habit: Habit) {
  editing.value = habit;
  formOpen.value = true;
}

function rowMenu(item: HabitOverviewItem): DropdownMenuItem[][] {
  const habit = item.habit;
  return [
    [
      {
        label: "Details",
        icon: "i-lucide-chart-line",
        to: `/app/habits/${habit.id}`,
      },
      {
        label: "Edit",
        icon: "i-lucide-pencil",
        onSelect: () => openEdit(habit),
      },
    ],
    [
      {
        label: "Delete",
        icon: "i-lucide-trash-2",
        color: "error",
        onSelect: () => {
          deleting.value = habit;
        },
      },
    ],
  ];
}

const dragEnabled = computed(() => store.sort === "manual");

async function onDragEnd() {
  await store.reorder(store.items.map((i) => i.habit.id)).catch(() => {
    toast.add({ title: "Could not reorder", color: "error" });
    load();
  });
}
</script>

<template>
  <UDashboardPanel id="habits">
    <template #header>
      <UDashboardNavbar title="Habits" :toggle="false">
        <template #leading>
          <UDashboardSidebarCollapse />
        </template>
        <template #right>
          <template v-if="auth.isLoggedIn && (store.loading || store.items.length)">
            <template v-if="viewReady">
              <UDropdownMenu v-if="view === 'cards'" :items="sortItems">
                <UButton
                  icon="i-lucide-arrow-up-down"
                  label="Sort"
                  color="neutral"
                  variant="ghost"
                  aria-label="Sort"
                  class="max-sm:px-1.5"
                  :ui="{ label: 'hidden sm:inline' }"
                />
              </UDropdownMenu>
              <USelect
                v-else
                v-model="period"
                :items="periodItems"
                class="w-24"
                aria-label="Period"
              />
              <UButton
                :icon="view === 'cards' ? 'i-lucide-table-2' : 'i-lucide-layout-grid'"
                :label="view === 'cards' ? 'Table' : 'Cards'"
                color="neutral"
                variant="ghost"
                :aria-label="view === 'cards' ? 'Switch to table' : 'Switch to cards'"
                :title="view === 'cards' ? 'Switch to table' : 'Switch to cards'"
                class="max-sm:px-1.5"
                :ui="{ label: 'hidden sm:inline' }"
                @click="pickView(view === 'cards' ? 'table' : 'cards')"
              />
            </template>
            <ExportMenu path="/export/report/xlsx" />
            <UButton
              icon="i-lucide-plus"
              label="New habit"
              class="hidden sm:inline-flex"
              @click="openCreate"
            />
            <UButton
              icon="i-lucide-plus"
              aria-label="New habit"
              class="sm:hidden"
              @click="openCreate"
            />
          </template>
        </template>
      </UDashboardNavbar>
    </template>

    <template #body>
      <div
        v-if="!auth.isLoggedIn"
        class="mx-auto flex max-w-md flex-col items-center gap-4 py-20 text-center"
      >
        <UIcon name="i-lucide-activity" class="size-12 text-primary" />
        <p class="text-highlighted text-xl font-semibold">Sign in to HabitFlow</p>
        <p class="text-muted text-sm">
          Track habits and streaks across all your devices.
        </p>
        <AuthTelegramLoginButton />
      </div>

      <div v-else-if="store.loading || !viewReady" class="flex justify-center py-16">
        <UIcon
          name="i-lucide-loader-circle"
          class="text-muted size-6 animate-spin"
        />
      </div>

      <div
        v-else-if="loadFailed && store.items.length === 0"
        class="flex flex-col items-center gap-4 py-20 text-center"
      >
        <p class="text-highlighted text-lg font-semibold">Could not load habits</p>
        <UButton label="Try again" variant="subtle" @click="fetchAppData" />
      </div>

      <div
        v-else-if="store.items.length === 0"
        class="mx-auto flex max-w-md flex-col items-center gap-4 py-20 text-center"
      >
        <UIcon name="i-lucide-sprout" class="text-muted size-10" />
        <p class="text-highlighted text-lg font-semibold">No habits yet</p>
        <p class="text-muted text-sm">
          Create your first habit and start building streaks.
        </p>
        <UButton
          icon="i-lucide-plus"
          label="New habit"
          @click="openCreate"
        />
      </div>

      <ul v-else-if="view === 'cards'" class="grid gap-3 sm:grid-cols-2 sm:gap-4 xl:grid-cols-3">
        <HabitCard
          v-for="item in store.items"
          :key="item.habit.id"
          :item="item"
          :dates="cardDates"
          :today="today"
          :show-question-marks="prefs?.show_question_marks ?? false"
          @toggle="onToggle(item, today)"
          @save="(value) => onSetValue(item, today, value)"
          @calendar="calendarHabit = item.habit.id"
        />
      </ul>

      <div v-else class="flex w-full items-start">
        <!-- LEFT COLUMN -->
        <div
          class="bg-default border-default z-10 w-56 shrink-0 border-r sm:w-64"
        >

          <!-- Header Left -->
          <div
            class="border-default flex h-12 items-center border-b px-2 pb-2 sm:px-3"
          >
            <div class="flex-1" />
            <UDropdownMenu :items="sortItems">
              <UButton
                icon="i-lucide-arrow-up-down"
                color="neutral"
                variant="ghost"
                size="xs"
                aria-label="Sort"
              />
            </UDropdownMenu>
          </div>

          <!-- Draggable Habits -->
          <draggable
            v-model="store.items"
            item-key="habit.id"
            handle=".drag-handle"
            :disabled="!dragEnabled"
            @end="onDragEnd"
          >
            <template #item="{ element: item }">
              <div
                data-testid="habit-row"
                class="border-default bg-default flex h-14 items-center gap-2 border-b px-2 sm:gap-2.5 sm:px-3"
              >
                <UIcon
                  name="i-lucide-grip-vertical"
                  class="drag-handle text-dimmed w-5 shrink-0"
                  :class="dragEnabled ? 'cursor-grab' : 'opacity-20'"
                />

                <NuxtLink
                  :to="`/app/habits/${item.habit.id}`"
                  class="flex min-w-0 flex-1 items-center gap-2 sm:gap-2.5"
                >
                  <HabitScoreRing
                    :score="item.score"
                    :color="paletteColor(item.habit.color)"
                  />
                  <div class="min-w-0 flex-1">
                    <p
                      class="truncate text-sm font-medium"
                      :style="{ color: paletteText(paletteColor(item.habit.color)) }"
                    >
                      {{ item.habit.name }}
                    </p>
                    <HabitMeta :item="item" class="mt-0.5" />
                  </div>
                </NuxtLink>
              </div>
            </template>
          </draggable>
        </div>

        <!-- RIGHT COLUMN: Scrollable Dates -->
        <div class="flex-1 overflow-x-auto pb-4">
          <div class="w-full min-w-max">
            <!-- Header Right -->
            <div
              class="border-default flex h-12 w-full items-center justify-start gap-2 border-b px-2 pb-2"
            >
              <div
                v-for="date in days"
                :key="date"
                class="text-muted w-9 text-center text-[11px] leading-tight uppercase"
                data-testid="date-header"
              >
                <div>{{ weekdayShort(date) }}</div>
                <div
                  class="font-semibold"
                  :class="date === today ? 'text-primary' : ''"
                >
                  {{ dayOfMonth(date) }}
                </div>
              </div>
            </div>

            <!-- Scrollable Cells -->
            <div>
              <div
                v-for="item in store.items"
                :key="item.habit.id"
                class="border-default flex h-14 w-full items-center justify-start gap-2 border-b px-2"
                data-testid="grid-cells"
              >
                <template v-for="date in days" :key="date">
                  <HabitNumberCell
                    v-if="item.habit.type === 1"
                    :name="item.habit.name"
                    :date="date"
                    :value="item.entries[date]"
                    :target-value="item.habit.target_value"
                    :target-type="item.habit.target_type"
                    :color="paletteColor(item.habit.color)"
                    :unit="item.habit.unit"
                    @save="(value) => onSetValue(item, date, value)"
                  />
                  <HabitCheckmarkCell
                    v-else
                    :name="item.habit.name"
                    :date="date"
                    :value="item.entries[date]"
                    :color="paletteColor(item.habit.color)"
                    :show-question-marks="prefs?.show_question_marks ?? false"
                    @toggle="onToggle(item, date)"
                  />
                </template>
              </div>
            </div>
          </div>
        </div>
      </div>

      <HabitCalendarModal
        v-if="calendarItem"
        :key="calendarItem.habit.id"
        :item="calendarItem"
        :today="today"
        :first-weekday="firstWeekday"
        @toggle="(date) => onToggle(calendarItem!, date)"
        @save="(date, value) => onSetValue(calendarItem!, date, value)"
        @closed="calendarHabit = null"
      />

      <HabitViewChooser :open="choosing" @pick="pickView" />

      <HabitFormModal v-model:open="formOpen" :habit="editing" />

      <UModal
        :open="deleting !== null"
        :title="`Delete “${deleting?.name}”?`"
        description="All its entries will be removed. This cannot be undone."
        @update:open="
          (open: boolean) => {
            if (!open) deleting = null;
          }
        "
      >
        <template #footer>
          <div class="flex w-full justify-end gap-2">
            <UButton
              label="Cancel"
              color="neutral"
              variant="ghost"
              @click="
                () => {
                  deleting = null;
                }
              "
            />
            <UButton
              label="Delete"
              color="error"
              icon="i-lucide-trash-2"
              @click="confirmDelete"
            />
          </div>
        </template>
      </UModal>
    </template>
  </UDashboardPanel>
</template>
