<script setup lang="ts">
// Telegram draws its own Back button on nested pages (plugins/telegram.client.ts).
// The arrow is for where there is none: a browser, or a Mini App older than Bot API 6.1.
const props = defineProps<{ to: string }>();

const { isMiniApp, parentPath, webApp } = useTelegram();
parentPath.value = props.to;
const hasNativeBack = computed(() => isMiniApp.value && !!webApp()?.isVersionAtLeast?.("6.1"));
</script>

<template>
  <UButton
    v-if="!hasNativeBack"
    icon="i-lucide-arrow-left"
    color="neutral"
    variant="ghost"
    :to="to"
    aria-label="Back"
  />
</template>
