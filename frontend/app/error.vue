<script setup lang="ts">
import type { NuxtError } from "#app";

const props = defineProps<{ error: NuxtError }>();

const message = computed(() => (props.error.statusCode === 404 ? "Page not found" : "Something went wrong"));
useHead({ title: message });
</script>

<template>
  <UApp>
    <UError
      :error="{ statusCode: error.statusCode, statusMessage: message }"
      :clear="{ label: 'Back to app' }"
      redirect="/app"
    />
  </UApp>
</template>
