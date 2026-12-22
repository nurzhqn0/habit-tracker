<script setup lang="ts">
import type {
  Friend,
  FriendInvite,
  FriendRequest,
  FriendRequestResult,
  FriendRequestStatus,
} from "~~/shared/types/friends";
import { apiFetch, statusOf } from "~/services/api/client";

definePageMeta({ layout: "dashboard" });
useHead({ title: "Profile" });

const auth = useAuthStore();
const authPhoto = useAuthPhoto();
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

const {
  data: requestsData,
  incoming,
  outgoing,
  refresh: loadRequests,
} = useFriendRequests();

onMounted(() => {
  loadFriends().catch(() => {});
  loadInvite().catch(() => {});
  loadRequests().catch(() => {});
});

const searchName = ref("");
const searching = ref(false);

function statusToast(status: FriendRequestStatus, username: string) {
  const handle = `@${username}`;
  switch (status) {
    case "sent":
      return { title: `Request sent to ${handle}`, color: "success" as const };
    case "accepted":
      return { title: `You and ${handle} are now friends`, color: "success" as const };
    case "not_registered":
      return { title: `${handle} is not on HabitFlow yet`, color: "warning" as const };
    case "self":
      return { title: "That is your own username", color: "warning" as const };
    case "already_friends":
      return { title: `You are already friends with ${handle}`, color: "neutral" as const };
    case "already_sent":
      return { title: `You already sent ${handle} a request`, color: "neutral" as const };
  }
}

async function sendRequest() {
  if (!searchName.value.trim() || searching.value) return;
  searching.value = true;
  try {
    const result = await apiFetch<FriendRequestResult>("/friends/requests", {
      method: "POST",
      body: { username: searchName.value },
    });
    toast.add(statusToast(result.status, result.username));
    if (result.status === "sent" || result.status === "accepted") {
      searchName.value = "";
      await Promise.allSettled([loadRequests(), loadFriends()]);
    }
  } catch (e) {
    toast.add({
      title:
        statusOf(e) === 429
          ? "Too many pending requests. Cancel some first"
          : "Could not send the request",
      color: "error",
    });
  } finally {
    searching.value = false;
  }
}

const busyRequest = ref<number | null>(null);

async function actOnRequest(
  request: FriendRequest,
  action: "accept" | "decline" | "cancel",
) {
  busyRequest.value = request.request_id;
  const path = `/friends/requests/${request.request_id}`;
  const session = cache.session();
  try {
    if (action === "cancel") await apiFetch(path, { method: "DELETE" });
    else await apiFetch(`${path}/${action}`, { method: "POST" });
    if (cache.session() !== session) return;
    if (requestsData.value) {
      const key = action === "cancel" ? "outgoing" : "incoming";
      requestsData.value = {
        ...requestsData.value,
        [key]: requestsData.value[key].filter((r) => r.request_id !== request.request_id),
      };
    }
    if (action === "accept") {
      toast.add({ title: `You and ${request.first_name} are now friends`, color: "success" });
      loadFriends().catch(() => {});
    }
  } catch {
    toast.add({ title: "Could not update the request", color: "error" });
    loadRequests().catch(() => {});
  } finally {
    busyRequest.value = null;
  }
}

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
              :src="authPhoto"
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
          <form class="flex gap-2" @submit.prevent="sendRequest">
            <UInput
              v-model="searchName"
              class="flex-1"
              icon="i-lucide-at-sign"
              placeholder="Telegram username"
              autocapitalize="none"
              autocomplete="off"
              :maxlength="64"
              aria-label="Friend username"
            />
            <UButton
              type="submit"
              label="Send request"
              :loading="searching"
              :disabled="!searchName.trim()"
            />
          </form>
        </UCard>

        <UCard v-if="incoming.length" data-testid="incoming-requests">
          <template #header>
            <p class="font-semibold text-highlighted">Incoming requests</p>
          </template>
          <ul class="-my-2 divide-y divide-default">
            <li
              v-for="request in incoming"
              :key="request.request_id"
              class="flex items-center gap-3 py-3"
              data-testid="incoming-request"
            >
              <UAvatar :src="request.photo_url" :alt="request.first_name" />
              <div class="min-w-0 flex-1">
                <p class="truncate font-medium text-highlighted">
                  {{ request.first_name }}
                </p>
                <p v-if="request.username" class="truncate text-sm text-muted">
                  @{{ request.username }}
                </p>
              </div>
              <UButton
                label="Accept"
                size="sm"
                :disabled="busyRequest === request.request_id"
                @click="actOnRequest(request, 'accept')"
              />
              <UButton
                label="Decline"
                size="sm"
                color="neutral"
                variant="subtle"
                :disabled="busyRequest === request.request_id"
                @click="actOnRequest(request, 'decline')"
              />
            </li>
          </ul>
        </UCard>

        <UCard v-if="outgoing.length" data-testid="outgoing-requests">
          <template #header>
            <p class="font-semibold text-highlighted">Sent requests</p>
          </template>
          <ul class="-my-2 divide-y divide-default">
            <li
              v-for="request in outgoing"
              :key="request.request_id"
              class="flex items-center gap-3 py-3"
              data-testid="outgoing-request"
            >
              <UAvatar :src="request.photo_url" :alt="request.first_name" />
              <div class="min-w-0 flex-1">
                <p class="truncate font-medium text-highlighted">
                  {{ request.first_name }}
                </p>
                <p v-if="request.username" class="truncate text-sm text-muted">
                  @{{ request.username }}
                </p>
              </div>
              <UButton
                label="Cancel"
                size="sm"
                color="neutral"
                variant="subtle"
                :disabled="busyRequest === request.request_id"
                @click="actOnRequest(request, 'cancel')"
              />
            </li>
          </ul>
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
