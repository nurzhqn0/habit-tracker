<script setup lang="ts">
import type { DropdownMenuItem } from "@nuxt/ui";
import draggable from "vuedraggable";
import type { RoomHabitWithLink } from "~~/shared/types/rooms";
import type { Preferences } from "~~/shared/types/api";
import { apiFetch } from "~/services/api/client";
import {
  lastNDateKeys,
  todayKey,
  weekdayShort,
  dayOfMonth,
} from "~/composables/useDates";
import { paletteColor } from "~/composables/usePalette";

const store = useRoomStore();
const toast = useToast();

const prefs = ref<Preferences | null>(null);
const period = ref<"week" | "month">("week");
const periodItems = [
  { label: "Week", value: "week" },
  { label: "Month", value: "month" },
];
const dayCount = computed(() => (period.value === "week" ? 7 : 31));
const days = computed(() => lastNDateKeys(dayCount.value)); // newest first
const today = todayKey();

const formOpen = ref(false);
const editing = ref<RoomHabitWithLink | null>(null);
const linkPickerFor = ref<RoomHabitWithLink | null>(null);
const deleteFor = ref<RoomHabitWithLink | null>(null);

async function loadRange() {
  const range = days.value;
  await store.setRange(range[range.length - 1]!, range[0]!);
}

onMounted(async () => {
  prefs.value = await apiFetch<Preferences>("/me/preferences").catch(
    () => null,
  );
  await loadRange().catch(() =>
    toast.add({ title: "Could not load room habits", color: "error" }),
  );
});

watch(period, () => {
  loadRange().catch(() =>
    toast.add({ title: "Could not load room habits", color: "error" }),
  );
});

function openHabitForm(item?: RoomHabitWithLink) {
  editing.value = item ?? null;
  formOpen.value = true;
}

async function onToggle(item: RoomHabitWithLink, date: string) {
  try {
    await store.toggle(item.habit.id, date);
  } catch {
    toast.add({ title: "Could not save entry", color: "error" });
  }
}

async function onSetValue(
  item: RoomHabitWithLink,
  date: string,
  value: number,
) {
  try {
    await store.setValue(item.habit.id, date, value);
  } catch {
    toast.add({ title: "Could not save entry", color: "error" });
  }
}

async function unlink(item: RoomHabitWithLink) {
  try {
    await store.unlink(item.habit.id);
    toast.add({ title: "Habit detached from room", color: "success" });
  } catch {
    toast.add({ title: "Could not detach habit", color: "error" });
  }
}

async function deleteHabit() {
  if (!deleteFor.value) return;
  try {
    await store.deleteHabit(deleteFor.value.habit.id);
    deleteFor.value = null;
    toast.add({ title: "Room habit deleted", color: "success" });
  } catch {
    toast.add({ title: "Could not delete room habit", color: "error" });
  }
}

const sortItems = computed<DropdownMenuItem[]>(() =>
  (
    [
      ["manual", "Manual order", "i-lucide-grip-vertical"],
      ["name", "By name", "i-lucide-arrow-down-a-z"],
      ["color", "By color", "i-lucide-palette"],
      ["strength", "By strength", "i-lucide-trending-up"],
      ["today", "By today's status", "i-lucide-circle-check"],
    ] as const
  ).map(([value, label, icon]) => ({
    label,
    icon,
    type: "checkbox" as const,
    checked: store.sort === value,
    onSelect: () => {
      store.sort = value;
    },
  })),
);

const dragEnabled = computed(() => store.isAdmin && store.sort === "manual");

async function onReorder(items: RoomHabitWithLink[]) {
  await store.reorder(items.map((i) => i.habit.id)).catch(() => {
    toast.add({ title: "Could not reorder", color: "error" });
  });
}

function formatRoomStreak(streak: number, habit: RoomHabitWithLink["habit"]): string {
  if (streak <= 0) return "";
  if (habit.freq_den === 7) return `${streak}w`;
  if (habit.freq_den >= 30) return `${streak}m`;
  return `${streak}d`;
}

function habitMenu(item: RoomHabitWithLink): DropdownMenuItem[][] {
  const sections: DropdownMenuItem[][] = [];

  const attachSection: DropdownMenuItem[] = [];
  if (item.linked_habit_id) {
    attachSection.push({
      label: "My personal habit",
      icon: "i-lucide-chart-line",
      to: `/app/habits/${item.linked_habit_id}`,
    });
    attachSection.push({
      label: "Detach personal habit",
      icon: "i-lucide-unlink",
      onSelect: () => unlink(item),
    });
  } else {
    attachSection.push({
      label: "Attach personal habit",
      icon: "i-lucide-link",
      onSelect: () => {
        linkPickerFor.value = item;
      },
    });
  }
  sections.push(attachSection);

  if (store.isAdmin) {
    sections.push([
      {
        label: "Edit room habit",
        icon: "i-lucide-pencil",
        onSelect: () => openHabitForm(item),
      },
      {
        label: "Delete room habit",
        icon: "i-lucide-trash-2",
        color: "error",
        onSelect: () => {
          deleteFor.value = item;
        },
      },
    ]);
  }

  return sections;
}
</script>

<template>
  <div class="flex flex-col gap-3 pt-4">
    <!-- Header Controls -->
    <div class="flex items-center justify-between gap-2">
      <USelect
        v-model="period"
        :items="periodItems"
        size="sm"
        class="w-24"
        aria-label="Period"
      />
      <UButton
        v-if="store.isAdmin"
        icon="i-lucide-plus"
        label="Add room habit"
        size="sm"
        @click="openHabitForm()"
      />
    </div>

    <!-- Empty State -->
    <div
      v-if="store.habits.length === 0"
      class="mx-auto flex max-w-md flex-col items-center gap-4 py-16 text-center"
    >
      <UIcon name="i-lucide-sprout" class="text-muted size-10" />
      <p class="text-highlighted text-lg font-semibold">No room habits yet</p>
      <p class="text-muted text-sm">
        {{
          store.isAdmin
            ? "Create a room habit to start tracking habits with room members."
            : "The room admin has not created any habits yet."
        }}
      </p>
      <UButton
        v-if="store.isAdmin"
        icon="i-lucide-plus"
        label="Create room habit"
        @click="openHabitForm()"
      />
    </div>

    <!-- Interactive Habits Grid -->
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

        <!-- Room Habits List -->
        <draggable
          :model-value="store.sortedHabits"
          item-key="habit.id"
          handle=".drag-handle"
          :disabled="!dragEnabled"
          @update:model-value="onReorder"
        >
          <template #item="{ element: item }">
            <div
              data-testid="room-habit-row"
              class="border-default bg-default flex h-14 items-center gap-2 border-b px-2 sm:gap-2.5 sm:px-3"
            >
              <UIcon
                v-if="dragEnabled"
                name="i-lucide-grip-vertical"
                class="drag-handle text-dimmed w-5 shrink-0 cursor-grab"
              />
              <HabitScoreRing
                :score="item.score"
                :color="paletteColor(item.habit.color)"
              />
              <div class="min-w-0 flex-1">
                <div class="flex items-center gap-1.5">
                  <span
                    class="size-2 shrink-0 rounded-full"
                    :style="{ backgroundColor: paletteColor(item.habit.color) }"
                  />
                  <p
                    class="truncate text-sm font-medium"
                    :style="{ color: paletteColor(item.habit.color) }"
                  >
                    {{ item.habit.name }}
                  </p>
                </div>
                <div class="text-muted mt-0.5 flex flex-wrap items-center gap-1.5 text-[11px] leading-tight">
                  <span v-if="item.streak >= 1" class="flex shrink-0 items-center gap-0.5 whitespace-nowrap">
                    <UIcon name="i-lucide-flame" class="size-3 text-amber-500" />
                    {{ formatRoomStreak(item.streak, item.habit) }}
                  </span>
                  <span v-if="item.habit.type === 1" class="shrink-0 whitespace-nowrap">
                    {{ item.habit.target_type === 0 ? "≥" : "≤" }}
                    {{ item.habit.target_value }} {{ item.habit.unit }}
                  </span>
                  <span
                    v-if="item.linked_habit_id"
                    class="text-primary flex shrink-0 items-center gap-0.5 whitespace-nowrap font-medium"
                    title="Attached to personal habit"
                  >
                    <UIcon name="i-lucide-link-2" class="size-3" />
                    Attached
                  </span>
                </div>
              </div>

              <UDropdownMenu :items="habitMenu(item)">
                <UButton
                  icon="i-lucide-ellipsis-vertical"
                  color="neutral"
                  variant="ghost"
                  size="xs"
                  class="shrink-0"
                  aria-label="Habit options"
                />
              </UDropdownMenu>
            </div>
          </template>
        </draggable>
      </div>

      <!-- RIGHT COLUMN: Interactive Dates Grid -->
      <div class="flex-1 overflow-x-auto pb-4">
        <div class="w-full min-w-max">
          <!-- Date Headers -->
          <div
            class="border-default flex h-12 w-full items-center justify-start gap-2 border-b px-2 pb-2"
          >
            <div
              v-for="date in days"
              :key="date"
              class="text-muted w-9 text-center text-[10px] leading-tight uppercase"
            >
              <div>{{ weekdayShort(date) }}</div>
              <div
                class="font-semibold"
                :class="date === today ? 'text-primary font-bold' : ''"
              >
                {{ dayOfMonth(date) }}
              </div>
            </div>
          </div>

          <!-- Cells Grid -->
          <div
            v-for="item in store.sortedHabits"
            :key="item.habit.id"
            class="border-default flex h-14 w-full items-center justify-start gap-2 border-b px-2"
          >
            <template v-for="date in days" :key="date">
              <HabitNumberCell
                v-if="item.habit.type === 1"
                :value="item.entries[date]"
                :target-value="item.habit.target_value"
                :target-type="item.habit.target_type"
                :color="paletteColor(item.habit.color)"
                :unit="item.habit.unit"
                @save="(val) => onSetValue(item, date, val)"
              />
              <HabitCheckmarkCell
                v-else
                :value="item.entries[date]"
                :color="paletteColor(item.habit.color)"
                :show-question-marks="prefs?.show_question_marks ?? false"
                @toggle="() => onToggle(item, date)"
              />
            </template>
          </div>
        </div>
      </div>
    </div>


    <!-- Modals -->
    <RoomsHabitModal v-model:open="formOpen" :item="editing" />
    <RoomsLinkPickerModal v-model="linkPickerFor" />
    <ConfirmModal
      :open="!!deleteFor"
      :title="`Delete “${deleteFor?.habit.name}”?`"
      description="The room habit and all its entries will be removed for every member. This cannot be undone."
      confirm-label="Delete room habit"
      confirm-icon="i-lucide-trash-2"
      @update:open="deleteFor = null"
      @confirm="deleteHabit"
    />
  </div>
</template>
