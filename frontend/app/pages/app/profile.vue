<script setup lang="ts">
import type { Friend, FriendInvite } from "~~/shared/types/friends";
import { apiFetch } from "~/services/api/client";

definePageMeta({ layout: "dashboard" });
useHead({ title: "Profile" });

const auth = useAuthStore();
const cache = useCacheStore();
const toast = useToast();
const { isMiniApp, webApp } = useTelegram();

const {
  data: friendsData,
  loading,
  refresh: loadFriends,
} = useCached(FRIENDS_KEY, () => apiFetch<Friend[]>("/friends"));
const friends = computed(() => friendsData.value ?? []);

const { data: invite, refresh: loadInvite } = useCached(FRIEND_INVITE_KEY, () =>
  apiFetch<FriendInvite>("/friends/invite"),
);

onMounted(() => {
  loadFriends().catch(() => {});
  loadInvite().catch(() => {});
});

async function shareInvite() {
  if (!invite.value) return;
  const { link } = invite.value;
  if (isMiniApp.value && webApp()?.openTelegramLink) {
    const text = "Add me as a friend on HabitFlow!";
    webApp()!.openTelegramLink!(
      `https://t.me/share/url?url=${encodeURIComponent(link)}&text=${encodeURIComponent(text)}`,
    );
    return;
  }
  try {
    await navigator.clipboard.writeText(link);
    toast.add({ title: "Invite link copied", color: "success" });
  } catch {
    toast.add({ title: "Could not copy the link", color: "error" });
  }
}

const rotateOpen = ref(false);
const rotateBusy = ref(false);

async function rotate() {
  rotateBusy.value = true;
  const session = cache.session();
  try {
    const rotated = await apiFetch<FriendInvite>("/friends/invite/rotate", {
      method: "POST",
    });
    if (cache.session() !== session) return;
    invite.value = rotated;
    rotateOpen.value = false;
    toast.add({
      title: "New link ready. Older links no longer work",
      color: "success",
    });
  } catch {
    toast.add({ title: "Could not rotate the link", color: "error" });
  } finally {
    rotateBusy.value = false;
  }
}
</script>

<template>
  <UDashboardPanel id="profile">
    <template #header>
      <UDashboardNavbar title="Profile" :toggle="false">
        <template #leading>
          <UDashboardSidebarCollapse />
        </template>
      </UDashboardNavbar>
    </template>

    <template #body>
      <div class="mx-auto flex w-full max-w-2xl flex-col gap-6">
        <UCard>
          <div class="flex items-center gap-4">
            <UAvatar
              :src="auth.user?.photo_url ?? undefined"
              :alt="auth.user?.first_name"
              size="3xl"
            />
            <div class="min-w-0 flex-1">
              <p class="truncate text-lg font-semibold text-highlighted">
                {{ auth.user?.first_name }}
              </p>
              <p v-if="auth.user?.username" class="truncate text-sm text-muted">
                @{{ auth.user.username }}
              </p>
              <p class="text-sm text-muted" data-testid="friend-count">
                {{ friends.length }}
                {{ friends.length === 1 ? "friend" : "friends" }}
              </p>
            </div>
          </div>
          <div class="mt-4 flex gap-2">
            <UButton
              class="flex-1 justify-center"
              icon="i-lucide-user-plus"
              label="Invite friend"
              :disabled="!invite"
              @click="shareInvite"
            />
            <UTooltip text="New link. Older links stop working">
              <UButton
                icon="i-lucide-refresh-cw"
                color="neutral"
                variant="subtle"
                aria-label="Rotate invite link"
                :disabled="!invite"
                @click="rotateOpen = true"
              />
            </UTooltip>
          </div>
        </UCard>

        <UCard>
          <template #header>
            <p class="font-semibold text-highlighted">Friends</p>
          </template>

          <div v-if="loading" class="flex justify-center py-8">
            <UIcon
              name="i-lucide-loader-circle"
              class="size-6 animate-spin text-muted"
            />
          </div>
          <p v-else-if="friends.length === 0" class="py-4 text-center text-sm text-muted">
            No friends yet. Send your invite link to add one.
          </p>
          <ul v-else class="-my-2 divide-y divide-default">
            <li v-for="friend in friends" :key="friend.id">
              <NuxtLink
                :to="`/app/friends/${friend.id}`"
                class="flex items-center gap-3 py-3"
                data-testid="friend-row"
              >
                <UAvatar :src="friend.photo_url" :alt="friend.first_name" />
                <div class="min-w-0 flex-1">
                  <p class="truncate font-medium text-highlighted">
                    {{ friend.first_name }}
                  </p>
                  <p v-if="friend.username" class="truncate text-sm text-muted">
                    @{{ friend.username }}
                  </p>
                </div>
                <UIcon name="i-lucide-chevron-right" class="size-4 text-muted" />
              </NuxtLink>
            </li>
          </ul>
        </UCard>
      </div>

      <ConfirmModal
        v-model:open="rotateOpen"
        title="Rotate invite link?"
        description="Your current link stops working. Friends you already have stay."
        confirm-label="Rotate"
        confirm-color="warning"
        confirm-icon="i-lucide-refresh-cw"
        @confirm="rotate"
      />
    </template>
  </UDashboardPanel>
</template>
