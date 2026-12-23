<script setup lang="ts">
import type { Friend, FriendInviteCard } from "~~/shared/types/friends";
import { apiFetch } from "~/services/api/client";

definePageMeta({ layout: "dashboard" });
useHead({ title: "Add friend" });

const route = useRoute();
const toast = useToast();
const cache = useCacheStore();
const code = String(route.params.code);

const card = ref<FriendInviteCard | null>(null);
const failed = ref(false);
const busy = ref(false);

onMounted(async () => {
  try {
    card.value = await apiFetch<FriendInviteCard>(`/friends/invite/${code}`);
  } catch {
    failed.value = true;
  }
});

async function accept() {
  busy.value = true;
  const session = cache.session();
  try {
    const friend = await apiFetch<Friend>(`/friends/invite/${code}/accept`, {
      method: "POST",
    });
    if (cache.session() !== session) return;
    cache.touch(FRIENDS_KEY);
    cache.evict(friendKey(friend.id));
    const list = cache.get<Friend[]>(FRIENDS_KEY);
    if (list) {
      cache.set(FRIENDS_KEY, [friend, ...list.filter((f) => f.id !== friend.id)]);
    }
    toast.add({ title: `You and ${friend.first_name} are friends`, color: "success" });
    await navigateTo("/app/profile", { replace: true });
  } catch {
    toast.add({ title: "Could not add friend", color: "error" });
  } finally {
    busy.value = false;
  }
}
</script>

<template>
  <div class="flex min-h-[50vh] flex-1 flex-col items-center justify-center gap-4 p-4 text-center">
    <template v-if="failed">
      <UIcon name="i-lucide-link-2-off" class="size-10 text-muted" />
      <h1 class="font-semibold text-highlighted">Invite link is invalid or expired</h1>
      <UButton to="/app/profile" label="Back to profile" variant="subtle" />
    </template>
    <UIcon v-else-if="!card" name="i-lucide-loader-circle" class="size-8 animate-spin text-muted" />
    <template v-else>
      <UAvatar :src="card.photo_url" :alt="card.first_name" size="3xl" />
      <div>
        <h1 class="text-lg font-semibold text-highlighted">{{ card.first_name }}</h1>
        <p v-if="card.username" class="text-sm text-muted">@{{ card.username }}</p>
      </div>
      <p v-if="card.is_self" class="text-sm text-muted">This is your own invite link.</p>
      <p v-else-if="card.already_friends" class="text-sm text-muted">
        You are already friends.
      </p>
      <UButton
        v-if="!card.is_self && !card.already_friends"
        icon="i-lucide-user-plus"
        label="Add friend"
        size="lg"
        :loading="busy"
        @click="accept"
      />
      <UButton
        v-else
        to="/app/profile"
        label="Go to profile"
        variant="subtle"
      />
    </template>
  </div>
</template>
