<script setup lang="ts">
defineProps<{
  label: string;
  value: number | null;
}>();
</script>

<template>
  <UCard>
    <p class="text-2xl font-bold tabular-nums">
      <template v-if="value !== null">{{ value }}</template>
      <USkeleton v-else class="h-8 w-12" />
    </p>
    <p class="text-muted text-xs">{{ label }}</p>
  </UCard>
</template>
