<script setup lang="ts">
import type { FriendShare } from "~~/shared/types/friends";
import { paletteColor } from "~/composables/usePalette";
import { apiFetch } from "~/services/api/client";

const props = defineProps<{ friendId: number; name: string }>();

const toast = useToast();
const cache = useCacheStore();

const shares = ref<FriendShare[]>([]);
const loaded = ref(false);
const failed = ref(false);
const pending = ref(new Set<number>());

onMounted(async () => {
  const session = cache.session();
  try {
    const list = await apiFetch<FriendShare[]>(`/friends/${props.friendId}/shares`);
    if (cache.session() !== session) return;
    shares.value = list;
    loaded.value = true;
  } catch {
    if (cache.session() === session) failed.value = true;
  }
});

async function toggle(share: FriendShare, on: boolean) {
  if (pending.value.has(share.habit_id)) return;
  const session = cache.session();
  pending.value = new Set(pending.value).add(share.habit_id);
  share.shared = on;
  try {
    await apiFetch(`/friends/${props.friendId}/shares/${share.habit_id}`, {
      method: on ? "PUT" : "DELETE",
    });
  } catch {
    if (cache.session() !== session) return;
    share.shared = !on;
    toast.add({ title: "Could not update sharing", color: "error" });
  } finally {
    const next = new Set(pending.value);
    next.delete(share.habit_id);
    pending.value = next;
  }
}
</script>

<template>
  <UCard v-if="loaded || failed" data-testid="friend-share-card">
    <template #header>
      <p class="font-semibold text-highlighted">You share with {{ name }}</p>
    </template>
    <p v-if="failed" class="text-sm text-muted">Could not load sharing</p>
    <p v-else-if="shares.length === 0" class="text-sm text-muted">You have no habits yet</p>
    <ul v-else class="-my-2 divide-y divide-default">
      <li
        v-for="share in shares"
        :key="share.habit_id"
        class="flex items-center gap-3 py-3"
        data-testid="friend-share-row"
      >
        <span
          class="size-3 shrink-0 rounded-full"
          :style="{ backgroundColor: paletteColor(share.color) }"
          aria-hidden="true"
        />
        <div class="min-w-0 flex-1">
          <p class="truncate font-medium text-highlighted">{{ share.name }}</p>
          <p v-if="share.all_friends" class="text-xs text-muted">All friends</p>
        </div>
        <USwitch
          :model-value="share.shared || share.all_friends"
          :disabled="share.all_friends || pending.has(share.habit_id)"
          :aria-label="share.name"
          @update:model-value="toggle(share, $event)"
        />
      </li>
    </ul>
  </UCard>
</template>
