<script setup lang="ts">
import type { NavigationMenuItem } from "@nuxt/ui";

const auth = useAuthStore();
const authPhoto = useAuthPhoto();
const { load: loadPrefs } = usePreferences();
const route = useRoute();
const { isMiniApp } = useTelegram();
const colorMode = useColorMode();

// Apply the user's saved theme on load so the toggle reflects their choice
// instead of the default. This wins over Telegram's scheme in the Mini App too
// — the plugin only paints the native chrome to match.
onMounted(async () => {
  if (!auth.isLoggedIn) return;
  const prefs = await loadPrefs();
  if (prefs?.theme) colorMode.preference = prefs.theme;
});

const isAdmin = useIsAdmin();

const { incoming: incomingRequests, refresh: loadRequests } = useFriendRequests();
onMounted(() => {
  if (auth.isLoggedIn) loadRequests().catch(() => {});
});

const tabs = computed<NavigationMenuItem[]>(() => [
  { label: "Habits", icon: "i-lucide-list-checks", to: "/app" },
  { label: "Rooms", icon: "i-lucide-users", to: "/app/rooms" },
  {
    label: "Profile",
    icon: "i-lucide-circle-user-round",
    to: "/app/profile",
    badge: incomingRequests.value.length || undefined,
  },
  { label: "Settings", icon: "i-lucide-settings", to: "/app/settings" },
]);

// Admin lives in the desktop sidebar only; on mobile it is a row in Settings.
const sidebarItems = computed<NavigationMenuItem[]>(() => [
  ...tabs.value,
  ...(isAdmin.value
    ? [{ label: "Admin", icon: "i-lucide-shield", to: "/app/admin" }]
    : []),
]);

function isActive(to: string): boolean {
  if (to === "/app") return route.path === "/app";
  if (to === "/app/profile") {
    return route.path.startsWith(to) || route.path.startsWith("/app/friends");
  }
  return route.path.startsWith(to);
}
</script>

<template>
  <UDashboardGroup>
    <UDashboardSidebar collapsible :min-size="14" :default-size="18">
      <template #header="{ collapsed }">
        <NuxtLink to="/app" class="flex items-center gap-2 font-bold text-highlighted">
          <UIcon name="i-lucide-activity" class="size-5 text-primary" />
          <span v-if="!collapsed">HabitFlow</span>
        </NuxtLink>
      </template>

      <template #default="{ collapsed }">
        <UNavigationMenu :collapsed="collapsed" :items="sidebarItems" orientation="vertical" />
      </template>

      <template #footer="{ collapsed }">
        <div v-if="auth.isLoggedIn" class="flex w-full items-center gap-2" :class="collapsed ? 'flex-col' : ''">
          <UAvatar :src="authPhoto" :alt="auth.user?.first_name" size="sm" />
          <UTooltip v-if="!collapsed" :text="auth.user?.first_name" class="flex-1 min-w-0">
            <span class="block truncate text-sm text-muted">
              {{ auth.user?.first_name }}
            </span>
          </UTooltip>
          <UColorModeButton v-if="!isMiniApp" />
        </div>
        <div v-else class="flex w-full justify-center">
          <UColorModeButton v-if="!isMiniApp" />
        </div>
      </template>
    </UDashboardSidebar>

    <main class="contents">
      <slot />
    </main>

    <nav
      class="fixed inset-x-0 bottom-0 z-40 flex border-t border-default bg-default lg:hidden"
      style="padding-bottom: var(--app-inset-bottom); padding-left: var(--app-inset-left); padding-right: var(--app-inset-right)"
      aria-label="Primary"
    >
      <NuxtLink
        v-for="item in tabs"
        :key="item.to as string"
        :to="item.to"
        class="flex flex-1 flex-col items-center gap-0.5 py-2 text-[11px] font-medium"
        :class="isActive(item.to as string) ? 'text-primary' : 'text-muted'"
      >
        <span class="relative">
          <UIcon :name="item.icon!" class="size-5" />
          <UBadge
            v-if="item.badge"
            :label="String(item.badge)"
            color="error"
            size="sm"
            class="absolute -right-3 -top-1.5 min-w-4 justify-center px-1"
            data-testid="requests-badge"
          />
        </span>
        {{ item.label }}
      </NuxtLink>
    </nav>
  </UDashboardGroup>
</template>
