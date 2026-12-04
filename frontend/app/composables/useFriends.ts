import type { FriendRequests } from "~~/shared/types/friends";
import { apiFetch } from "~/services/api/client";

export const FRIENDS_KEY = "friends";
export const FRIEND_INVITE_KEY = "friends/invite";
export const FRIEND_REQUESTS_KEY = "friends/requests";
export const friendKey = (friendId: number) => `friends/${friendId}`;

export function useFriendRequests() {
  const { data, loading, refresh } = useCached(FRIEND_REQUESTS_KEY, () =>
    apiFetch<FriendRequests>("/friends/requests"),
  );
  const incoming = computed(() => data.value?.incoming ?? []);
  const outgoing = computed(() => data.value?.outgoing ?? []);
  return { data, loading, refresh, incoming, outgoing };
}
