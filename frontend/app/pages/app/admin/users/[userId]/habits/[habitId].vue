<script setup lang="ts">
definePageMeta({ layout: "dashboard", middleware: "admin" });

const route = useRoute();
const router = useRouter();
const toast = useToast();
const userId = Number(route.params.userId);
const habitId = Number(route.params.habitId);
const base = `/admin/users/${userId}/habits/${habitId}`;
const backTo = `/app/admin/users/${userId}`;

const stats = useHabitStats(base);
const { loading, refresh, habit } = stats;

useHead({ title: computed(() => habit.value?.name ?? "Habit") });

onMounted(() =>
  refresh().catch(() => {
    toast.add({ title: "Could not load habit", color: "error" });
    router.replace(backTo);
  }),
);
</script>

<template>
  <UDashboardPanel id="admin-habit-detail">
    <template #header>
      <UDashboardNavbar :toggle="false">
        <template #leading>
          <UButton
            icon="i-lucide-arrow-left"
            color="neutral"
            variant="ghost"
            :to="backTo"
            aria-label="Back"
          />
        </template>
        <template #title>
          <span v-if="habit">{{ habit.name }}</span>
          <USkeleton v-else class="h-5 w-36" />
        </template>
      </UDashboardNavbar>
    </template>

    <template #body>
      <div v-if="loading" class="flex justify-center py-16">
        <UIcon
          name="i-lucide-loader-circle"
          class="text-muted size-6 animate-spin"
        />
      </div>

      <HabitStatsReadonly v-else-if="habit" :stats="stats" />
    </template>
  </UDashboardPanel>
</template>
