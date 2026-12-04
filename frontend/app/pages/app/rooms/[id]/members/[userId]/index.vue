<script setup lang="ts">
import type { HabitOverviewItem } from "~~/shared/types/habits";
import type { RoomMember } from "~~/shared/types/rooms";
import type { RoomBundle } from "~/stores/room";
import { apiFetch } from "~/services/api/client";
import { listMembers } from "~/services/api/rooms";
import {
  lastNDateKeys,
  todayKey,
  weekdayShort,
  dayOfMonth,
} from "~/composables/useDates";
import { paletteColor } from "~/composables/usePalette";

definePageMeta({ layout: "dashboard" });

const route = useRoute();
const router = useRouter();
const toast = useToast();
const view = useRoomViewStore();
const roomId = Number(route.params.id);
const userId = Number(route.params.userId);

const cachedMembers = useCacheStore().get<RoomBundle>(roomKey(roomId))?.members ?? [];
const member = ref<RoomMember | null>(
  [view.viewedMember, ...cachedMembers].find(
    (m) => m?.user_id === userId,
  ) ?? null,
);
const { prefs, load: loadPrefs } = usePreferences();

const period = ref<"week" | "month">("week");
const periodItems = [
  { label: "Week", value: "week" },
  { label: "Month", value: "month" },
];
const dayCount = computed(() => (period.value === "week" ? 7 : 31));
const days = computed(() => lastNDateKeys(dayCount.value)); // newest first
const today = todayKey();

const title = computed(() =>
  member.value ? `${member.value.first_name} — habits` : "Member habits",
);
useHead({ title });

function formatStreak(streak: number, habit: HabitOverviewItem["habit"]): string {
  if (streak <= 0) return "";
  if (habit.freq_den === 7) {
    return `${streak} ${streak === 1 ? "week" : "weeks"}`;
  }
  if (habit.freq_den >= 30) {
    return `${streak} ${streak === 1 ? "month" : "months"}`;
  }
  return `${streak} ${streak === 1 ? "day" : "days"}`;
}

const {
  data,
  loading,
  refresh: load,
} = useCached(() => `room/${roomId}/member/${userId}/${period.value}`, () => {
  const range = days.value;
  return apiFetch<HabitOverviewItem[]>(`/rooms/${roomId}/members/${userId}/overview`, {
    query: { from: range[range.length - 1], to: range[0] },
  });
});
const items = computed(() => data.value ?? []);

onMounted(async () => {
  try {
    await Promise.all([
      loadPrefs(),
      load(),
      member.value
        ? null
        : listMembers(roomId).then((members) => {
            member.value = members.find((m) => m.user_id === userId) ?? null;
          }),
    ]);
  } catch {
    toast.add({ title: "Could not load member habits", color: "error" });
    router.replace(`/app/rooms/${roomId}`);
  }
});

function openHabit(habit: HabitOverviewItem["habit"]) {
  view.viewedHabit = { id: habit.id, name: habit.name };
}

watch(period, () => {
  load().catch(() =>
    toast.add({ title: "Could not load habits", color: "error" }),
  );
});
</script>

<template>
  <UDashboardPanel id="member-habits">
    <template #header>
      <UDashboardNavbar :toggle="false">
        <template #leading>
          <UButton
            icon="i-lucide-arrow-left"
            color="neutral"
            variant="ghost"
            :to="`/app/rooms/${roomId}`"
            aria-label="Back"
          />
        </template>
        <template #title>
          <span v-if="member">{{ member.first_name }} — habits</span>
          <USkeleton v-else class="h-5 w-36" />
        </template>
        <template #right>
          <UAvatar
            v-if="member"
            :src="member.photo_url ?? undefined"
            :alt="member.first_name"
            size="sm"
          />
          <USkeleton v-else class="size-7 rounded-full" />
          <USelect
            v-model="period"
            :items="periodItems"
            size="sm"
            class="w-24"
            aria-label="Period"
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
        v-else-if="items.length === 0"
        class="mx-auto flex max-w-md flex-col items-center gap-4 py-20 text-center"
      >
        <UIcon name="i-lucide-sprout" class="text-muted size-10" />
        <p class="text-highlighted text-lg font-semibold">
          No habits for this room
        </p>
        <p class="text-muted text-sm">
          No room habits have been created yet.
        </p>
      </div>


      <div v-else class="min-w-fit">
        <div>
          <div class="border-default flex items-center gap-2 border-b pb-2">
            <div
              class="bg-default sticky left-0 z-10 flex flex-1 items-center gap-2 self-stretch"
            >
              <div class="min-w-28 flex-1 sm:min-w-40" />
            </div>
            <div
              v-for="date in days"
              :key="date"
              class="text-muted w-9 text-center text-[10px] leading-tight uppercase"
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

          <div
            v-for="item in items"
            :key="item.habit.id"
            data-testid="member-habit-row"
            class="border-default flex items-center gap-2 border-b py-1"
          >
            <div
              class="bg-default sticky left-0 z-10 flex flex-1 items-center gap-2 self-stretch"
            >
              <NuxtLink
                :to="`/app/rooms/${roomId}/members/${userId}/habits/${item.habit.id}`"
                class="flex min-w-44 flex-1 items-center gap-2 sm:min-w-56 sm:gap-2.5"
                @click="openHabit(item.habit)"
              >
                <HabitScoreRing
                  :score="item.score"
                  :color="paletteColor(item.habit.color)"
                />
                <div class="min-w-0 flex-1">
                  <p
                    class="truncate text-sm font-medium"
                    :style="{ color: paletteColor(item.habit.color) }"
                  >
                    {{ item.habit.name }}
                  </p>
                  <div class="text-muted mt-0.5 flex flex-wrap items-center gap-1.5 text-[11px] leading-tight">
                    <span
                      v-if="item.streak >= 1"
                      class="flex shrink-0 items-center gap-0.5 whitespace-nowrap"
                    >
                      <UIcon name="i-lucide-flame" class="size-3 text-warning" />
                      {{ formatStreak(item.streak, item.habit) }}
                    </span>
                    <span
                      v-if="item.habit.type === 1"
                      class="shrink-0 whitespace-nowrap"
                    >
                      {{ item.habit.target_type === 0 ? "≥" : "≤" }}
                      {{ item.habit.target_value }} {{ item.habit.unit }}
                    </span>
                  </div>
                </div>
              </NuxtLink>
            </div>

            <template v-for="date in days" :key="date">
              <HabitNumberCell
                v-if="item.habit.type === 1"
                :value="item.entries[date]"
                :target-value="item.habit.target_value"
                :target-type="item.habit.target_type"
                :color="paletteColor(item.habit.color)"
                :unit="item.habit.unit"
                readonly
              />
              <HabitCheckmarkCell
                v-else
                :value="item.entries[date]"
                :color="paletteColor(item.habit.color)"
                :show-question-marks="prefs?.show_question_marks ?? false"
                readonly
              />
            </template>
          </div>
        </div>
      </div>
    </template>
  </UDashboardPanel>
</template>
