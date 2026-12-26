<script lang="ts">
const compact = new Intl.NumberFormat("en", { notation: "compact", maximumSignificantDigits: 3 });
</script>

<script setup lang="ts">
import { paletteText } from "~/composables/usePalette";

defineOptions({ inheritAttrs: false });

const props = defineProps<{
  value: number | undefined; // stored x1000
  name: string;
  date: string;
  targetValue: number;
  targetType: 0 | 1;
  color: string;
  unit: string;
  readonly?: boolean;
  instantClose?: boolean;
}>();

const emit = defineEmits<{ save: [value: number] }>();

const open = ref(false);
const input = ref("");

const real = computed(() => (props.value !== undefined && props.value >= 0 ? props.value / 1000 : null));
const reached = computed(() => {
  if (real.value === null) return false;
  return props.targetType === 0 ? real.value >= props.targetValue : real.value <= props.targetValue;
});
const exact = computed(() => (real.value !== null ? String(real.value) : "-"));
const label = computed(() =>
  real.value === null || exact.value.length <= 5 ? exact.value : compact.format(real.value),
);
const title = computed(() => (label.value !== exact.value ? exact.value : undefined));
const ariaLabel = computed(() => {
  const entry = real.value === null ? "no entry" : `${exact.value} ${props.unit}`.trim();
  return `${props.name}, ${props.date}: ${entry}`;
});

function openPopover() {
  input.value = real.value !== null ? String(real.value) : "";
  open.value = true;
}

function save() {
  const parsed = Number(input.value);
  if (Number.isFinite(parsed) && parsed >= 0) {
    emit("save", Math.round(parsed * 1000));
    open.value = false;
  }
}
</script>

<template>
  <div
    v-if="readonly"
    role="img"
    :aria-label="ariaLabel"
    class="flex h-9 w-9 shrink-0 items-center justify-center rounded-md text-[11px] tracking-tight whitespace-nowrap tabular-nums"
    :class="reached ? 'font-bold' : 'text-muted'"
    :style="reached ? { color: paletteText(color) } : {}"
    :title="title"
  >
    {{ label }}
  </div>
  <UPopover
    v-else
    v-model:open="open"
    :ui="instantClose ? { content: 'data-[state=closed]:animate-none' } : undefined"
  >
    <button
      type="button"
      class="flex h-9 w-9 shrink-0 items-center justify-center rounded-md text-[11px] tracking-tight whitespace-nowrap tabular-nums transition hover:bg-elevated"
      :class="reached ? 'font-bold' : 'text-muted hover:text-toned'"
      :style="reached ? { color: paletteText(color) } : {}"
      :title="title"
      :aria-label="ariaLabel"
      v-bind="$attrs"
      @click="openPopover"
    >
      <slot :label="label">{{ label }}</slot>
    </button>

    <template #content>
      <form class="flex items-center gap-2 p-2" @submit.prevent="save">
        <UInput
          v-model="input"
          type="number"
          step="any"
          min="0"
          autofocus
          :placeholder="`0 ${unit}`"
          aria-label="Value"
          class="w-28"
        />
        <span v-if="unit" class="text-xs text-muted">{{ unit }}</span>
        <UButton type="submit" size="sm" icon="i-lucide-check" aria-label="Save" />
      </form>
    </template>
  </UPopover>
</template>
