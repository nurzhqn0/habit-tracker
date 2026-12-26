<script setup lang="ts">
import { NO, SKIP, UNKNOWN, YES_AUTO, YES_MANUAL } from "~~/shared/types/habits";

const props = defineProps<{
  value: number | undefined;
  name: string;
  date: string;
  color: string;
  showQuestionMarks: boolean;
  readonly?: boolean;
}>();

const emit = defineEmits<{ toggle: [] }>();

const { impact } = useTelegram();

function onToggle() {
  if (props.readonly) return;
  impact("light");
  emit("toggle");
}

const display = computed(() => {
  const value = props.value ?? UNKNOWN;
  switch (value) {
    case YES_MANUAL:
      return { state: "done", icon: "i-lucide-check", style: { color: props.color }, cls: "font-bold" };
    case YES_AUTO:
      return { state: "done automatically", icon: "i-lucide-check", style: { color: props.color, opacity: 0.45 }, cls: "" };
    case SKIP:
      return { state: "skipped", icon: "i-lucide-fast-forward", style: { color: props.color }, cls: "" };
    case NO:
      return { state: "not done", icon: "i-lucide-x", style: {}, cls: "text-dimmed" };
    default:
      return props.showQuestionMarks
        ? { state: "no entry", icon: "i-lucide-circle-help", style: {}, cls: "text-dimmed opacity-60" }
        : { state: "no entry", icon: "i-lucide-x", style: {}, cls: "text-dimmed opacity-40" };
  }
});
</script>

<template>
  <component
    :is="readonly ? 'div' : 'button'"
    :type="readonly ? undefined : 'button'"
    :role="readonly ? 'img' : undefined"
    :aria-label="`${name}, ${date}: ${display.state}`"
    data-testid="check-cell"
    class="flex size-9 items-center justify-center rounded-md"
    :class="readonly ? '' : 'transition hover:bg-elevated active:scale-90'"
    @click="onToggle"
  >
    <slot>
      <UIcon :name="display.icon" class="size-5" :class="display.cls" :style="display.style" />
    </slot>
  </component>
</template>
