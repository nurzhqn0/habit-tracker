<script setup lang="ts">
import type { FeedEvent } from "~~/shared/types/rooms";
import { getFeed } from "~/services/api/rooms";

const store = useRoomStore();

const PAGE = 30;

const { data, refresh } = useCached(
  () => `room/${store.roomId}/feed`,
  async () => {
    const events = await getFeed(store.roomId, { limit: PAGE });
    return { events, done: events.length < PAGE };
  },
);
const feed = computed<FeedEvent[]>(() => data.value?.events ?? []);
const done = computed(() => data.value?.done ?? false);

async function loadMore() {
  const current = data.value;
  if (!current || current.done) return;
  const roomId = store.roomId;
  const key = `room/${roomId}/feed`;
  const cache = useCacheStore();
  const untouched = cache.mark(key);
  const cursor = current.events.at(-1)?.id;
  const events = await getFeed(roomId, { limit: PAGE, ...(cursor ? { cursor } : {}) });
  if (!untouched()) return;
  cache.set(key, { events: [...current.events, ...events], done: events.length < PAGE });
}

onMounted(refresh);

function feedTime(createdAt: string): string {
  return new Date(createdAt + "Z").toLocaleString(undefined, {
    month: "short",
    day: "numeric",
    hour: "numeric",
    minute: "2-digit",
  });
}

function feedText(event: FeedEvent): string {
  switch (event.type) {
    case "entry_completed":
      return `completed ${event.room_habit_name ?? "a habit"}`;
    case "member_joined":
      return "joined the room";
    case "member_left":
      return "left the room";
    case "habit_linked":
      return `linked a habit to ${event.room_habit_name ?? "a room habit"}`;
    case "room_habit_created":
      return `added room habit ${event.room_habit_name ?? ""}`;
    default:
      return event.type;
  }
}
</script>

<template>
  <div class="flex flex-col gap-2 pt-4">
    <p v-if="feed.length === 0" class="text-muted py-10 text-center text-sm">
      No activity yet.
    </p>
    <div
      v-for="event in feed"
      :key="event.id"
      class="flex items-center gap-3 py-1.5"
    >
      <UAvatar
        :src="event.photo_url ?? undefined"
        :alt="event.first_name"
        size="xs"
      />
      <p class="text-default min-w-0 flex-1 text-sm wrap-anywhere">
        <span class="font-medium">{{ event.first_name }}</span>
        {{ feedText(event) }}
      </p>
      <span class="text-muted shrink-0 text-xs whitespace-nowrap tabular-nums">
        {{ feedTime(event.created_at) }}
      </span>
    </div>
    <UButton
      v-if="!done && feed.length > 0"
      label="Load more"
      variant="ghost"
      color="neutral"
      class="self-center"
      @click="loadMore"
    />
  </div>
</template>
