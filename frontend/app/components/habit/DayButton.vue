<script setup lang="ts">
import type { Habit } from "~~/shared/types/habits";
import { paletteColor } from "~/composables/usePalette";

const props = defineProps<{
  habit: Habit;
  date: string;
  value: number | undefined;
  showQuestionMarks?: boolean;
}>();

const emit = defineEmits<{ toggle: []; save: [value: number] }>();

const color = computed(() => paletteColor(props.habit.color));
const fill = computed(() => markedFill(props.value, props.habit, color.value));
</script>

<template>
  <HabitNumberCell
    v-if="habit.type === 1"
    instant-close
    :name="habit.name"
    :date="date"
    :value="value"
    :target-value="habit.target_value"
    :target-type="habit.target_type"
    :color="color"
    :unit="habit.unit"
    :style="fill"
    @save="(number) => emit('save', number)"
  >
    <template #default="{ label }">
      <slot :label="label" />
    </template>
  </HabitNumberCell>
  <HabitCheckmarkCell
    v-else
    :name="habit.name"
    :date="date"
    :value="value"
    color="currentColor"
    :show-question-marks="showQuestionMarks"
    :style="fill"
    @toggle="emit('toggle')"
  >
    <slot />
  </HabitCheckmarkCell>
</template>
