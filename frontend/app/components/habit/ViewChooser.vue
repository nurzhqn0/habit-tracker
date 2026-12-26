<script setup lang="ts">
defineProps<{ open: boolean }>();
const emit = defineEmits<{ pick: [view: "table" | "cards"] }>();

const VIEWS = [
  { value: "table", label: "Table", text: "One row per habit with its last days" },
  { value: "cards", label: "Cards", text: "Half a year of each habit as dots" },
] as const;

function focusDialogNotClose(event: Event) {
  event.preventDefault();
  (event.currentTarget as HTMLElement).focus();
}
</script>

<template>
  <UModal
    :open="open"
    title="Choose your habits view"
    description="You can switch at any time at the top of the page."
    :ui="{ wrapper: 'pe-8' }"
    :content="{ onOpenAutoFocus: focusDialogNotClose }"
    @update:open="(isOpen) => !isOpen && emit('pick', 'table')"
  >
    <template #body>
      <div class="grid grid-cols-2 gap-3">
        <button
          v-for="view in VIEWS"
          :key="view.value"
          type="button"
          class="border-default hover:border-accented hover:bg-elevated/50 flex flex-col gap-3 rounded-lg border p-3 text-left transition"
          @click="emit('pick', view.value)"
        >
          <span aria-hidden="true" class="flex h-24 w-full flex-col justify-between">
            <template v-if="view.value === 'table'">
              <span v-for="row in 4" :key="row" class="flex items-center gap-1.5">
                <span class="border-primary/60 size-3.5 shrink-0 rounded-full border-2" />
                <span class="bg-accented h-1.5 flex-1 rounded-full" />
                <span
                  v-for="day in 4"
                  :key="day"
                  class="size-3 shrink-0 rounded-xs"
                  :class="(row * 2 + day) % 5 > 1 ? 'bg-primary' : 'bg-accented'"
                />
              </span>
            </template>
            <span
              v-else
              class="border-default mx-auto flex w-full max-w-36 flex-col gap-1.5 rounded-md border p-2"
            >
              <span class="flex items-center gap-1.5">
                <span class="border-primary/60 size-3.5 shrink-0 rounded-full border-2" />
                <span class="bg-accented h-1.5 w-1/2 rounded-full" />
                <span class="bg-primary ms-auto size-4.5 shrink-0 rounded-sm" />
              </span>
              <span class="grid grid-cols-12 gap-0.5">
                <span
                  v-for="day in 60"
                  :key="day"
                  class="aspect-square rounded-[2px]"
                  :class="(day * 5) % 7 > 2 ? 'bg-primary' : 'bg-accented'"
                />
              </span>
            </span>
          </span>
          <span>
            <span class="text-highlighted block font-medium">{{ view.label }}</span>
            <span class="text-muted block text-sm">{{ view.text }}</span>
          </span>
        </button>
      </div>
    </template>
  </UModal>
</template>
