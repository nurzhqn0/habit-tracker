<script setup lang="ts">
import type { HabitOverviewItem } from "~~/shared/types/habits";

defineProps<{ item: HabitOverviewItem }>();
</script>

<template>
  <div class="text-muted flex flex-wrap items-center gap-1.5 text-[11px] leading-tight">
    <span
      v-if="item.streak >= 1"
      class="flex shrink-0 items-center gap-0.5 whitespace-nowrap"
    >
      <UIcon name="i-lucide-flame" class="size-3 text-warning-500 dark:text-warning" />
      {{ formatStreak(item.streak, item.habit) }}
    </span>
    <span
      v-if="item.habit.type === 1"
      class="shrink-0 whitespace-nowrap"
    >
      {{ item.habit.target_type === 0 ? "≥" : "≤" }}
      {{ item.habit.target_value }} {{ item.habit.unit }}
    </span>
    <span
      v-if="item.habit.is_linked"
      class="text-primary flex shrink-0 items-center gap-0.5 whitespace-nowrap font-medium"
      title="Attached to room habit"
    >
      <UIcon name="i-lucide-link-2" class="size-3" />
      <span>Room</span>
    </span>
  </div>
</template>
