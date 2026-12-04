<script setup lang="ts">
import type { Friend, FriendProfile } from "~~/shared/types/friends";
import { apiFetch, statusOf } from "~/services/api/client";

definePageMeta({ layout: "dashboard" });

const route = useRoute();
const toast = useToast();
const cache = useCacheStore();
const friendId = Number(route.params.id);

const missing = ref(false);
const { data: profile, loading, refresh } = useCached(friendKey(friendId), () =>
  apiFetch<FriendProfile>(`/friends/${friendId}`),
);

useHead({ title: computed(() => profile.value?.first_name ?? "Friend") });

onMounted(() =>
  refresh().catch((error) => {
    if (statusOf(error) === 404) missing.value = true;
  }),
);

const removeOpen = ref(false);
const busy = ref(false);

const menu = [
  [
    {
      label: "Remove friend",
      icon: "i-lucide-user-minus",
      color: "error" as const,
      onSelect: () => {
        removeOpen.value = true;
      },
    },
  ],
];

async function remove() {
  busy.value = true;
  const session = cache.session();
  try {
    await apiFetch(`/friends/${friendId}`, { method: "DELETE" });
    if (cache.session() !== session) return;
    cache.touch(FRIENDS_KEY);
    cache.evict(friendKey(friendId));
    const list = cache.get<Friend[]>(FRIENDS_KEY);
    if (list) cache.set(FRIENDS_KEY, list.filter((f) => f.id !== friendId));
    removeOpen.value = false;
    await navigateTo("/app/profile", { replace: true });
  } catch {
    toast.add({ title: "Could not remove friend", color: "error" });
  } finally {
    busy.value = false;
  }
}
</script>

<template>
  <UDashboardPanel id="friend">
    <template #header>
      <UDashboardNavbar :toggle="false">
        <template #leading>
          <UButton
            icon="i-lucide-arrow-left"
            color="neutral"
            variant="ghost"
            to="/app/profile"
            aria-label="Back"
          />
        </template>
        <template #title>
          <span v-if="profile">{{ profile.first_name }}</span>
          <USkeleton v-else-if="!missing" class="h-5 w-36" />
        </template>
        <template #right>
          <UDropdownMenu v-if="profile && !missing" :items="menu">
            <UButton
              icon="i-lucide-ellipsis-vertical"
              color="neutral"
              variant="ghost"
              aria-label="Friend options"
            />
          </UDropdownMenu>
        </template>
      </UDashboardNavbar>
    </template>

    <template #body>
      <div v-if="missing" class="flex flex-col items-center gap-4 py-16 text-center">
        <UIcon name="i-lucide-user-x" class="size-10 text-muted" />
        <p class="font-semibold text-highlighted">You are not friends with this user</p>
        <UButton to="/app/profile" label="Back to profile" variant="subtle" />
      </div>

      <div v-else-if="loading" class="flex justify-center py-16">
        <UIcon name="i-lucide-loader-circle" class="size-6 animate-spin text-muted" />
      </div>

      <div v-else-if="profile" class="mx-auto flex w-full max-w-2xl flex-col gap-6">
        <UCard>
          <div class="flex items-center gap-4">
            <UAvatar :src="profile.photo_url" :alt="profile.first_name" size="3xl" />
            <div class="min-w-0 flex-1">
              <p class="truncate text-lg font-semibold text-highlighted">
                {{ profile.first_name }}
              </p>
              <p v-if="profile.username" class="truncate text-sm text-muted">
                @{{ profile.username }}
              </p>
              <p class="text-sm text-muted">
                {{ profile.friend_count }}
                {{ profile.friend_count === 1 ? "friend" : "friends" }}
              </p>
            </div>
          </div>
        </UCard>
      </div>

      <ConfirmModal
        v-model:open="removeOpen"
        title="Remove friend?"
        :description="`You and ${profile?.first_name ?? 'this user'} will no longer be friends.`"
        confirm-label="Remove"
        confirm-icon="i-lucide-user-minus"
        @confirm="remove"
      />
    </template>
  </UDashboardPanel>
</template>
