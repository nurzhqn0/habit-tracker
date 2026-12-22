<script setup lang="ts">
import type { LeaderboardRow } from "~~/shared/types/rooms";
import { getLeaderboard } from "~/services/api/rooms";

const store = useRoomStore();
const auth = useAuthStore();

const period = ref<"week" | "month" | "all">("week");
const { data, refresh } = useCached(
  () => `room/${store.roomId}/leaderboard/${period.value}`,
  () => getLeaderboard(store.roomId, period.value),
);
const rows = computed<LeaderboardRow[]>(() => data.value ?? []);
const periodItems = [
  { label: "Week", value: "week" },
  { label: "Month", value: "month" },
  { label: "All", value: "all" },
];

onMounted(refresh);
watch(period, refresh);
</script>

<template>
  <div class="flex flex-col gap-3 pt-4">
    <div class="flex justify-end">
      <USelect
        v-model="period"
        :items="periodItems"
        size="sm"
        class="w-28"
        aria-label="Period"
      />
    </div>
    <UCard>
      <ol class="divide-default flex flex-col divide-y">
        <li
          v-for="(row, index) in rows"
          :key="row.user_id"
          class="flex items-center gap-3 py-2.5"
        >
          <span
            class="w-6 text-center font-bold"
            :class="index === 0 ? 'text-warning-700 dark:text-warning' : 'text-muted'"
          >
            {{ index + 1 }}
          </span>
          <UAvatar
            :src="row.photo_url ?? undefined"
            :alt="row.first_name"
            size="sm"
          />
          <div class="min-w-0 flex-1">
            <p class="text-default flex flex-wrap items-baseline gap-x-1 text-sm font-medium">
              <span class="truncate">{{ row.first_name }}</span>
              <span v-if="row.user_id === auth.user?.id" class="text-muted text-xs">(you)</span>
            </p>
            <p class="text-muted text-xs">
              {{ row.linked_habits }} attached
            </p>
          </div>
          <div class="flex items-center gap-2 text-sm tabular-nums sm:gap-4">
            <span class="text-muted flex items-center gap-1">
              <UIcon name="i-lucide-flame" class="text-warning size-4" />{{
                row.streak
              }}
            </span>
            <span class="text-muted">{{ row.completions }} done</span>
            <span class="text-highlighted w-12 text-right font-semibold">
              {{ Math.round(row.score * 100) }}%
            </span>
          </div>
        </li>
      </ol>
    </UCard>
  </div>
</template>
