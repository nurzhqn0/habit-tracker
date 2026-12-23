<script setup lang="ts">
import type { Preferences } from "~~/shared/types/api";
import { apiFetch } from "~/services/api/client";

definePageMeta({ layout: "dashboard" });
useHead({ title: "Settings" });

const toast = useToast();
const auth = useAuthStore();
const isAdmin = useIsAdmin();
const colorMode = useColorMode();
const { sendToTelegram, sending } = useDownload();
const { botUsername } = useRuntimeConfig().public;

const { prefs, load: loadPrefs, save: savePrefs } = usePreferences();
const importing = ref(false);
const fileInput = ref<HTMLInputElement>();

const TIMEZONES = Intl.supportedValuesOf?.("timeZone") ?? ["UTC"];
const WEEKDAYS = ["Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday", "Sunday"];

onMounted(async () => {
  // Refresh bot_linked in case the user connected the bot after logging in.
  auth.refreshUser().catch(() => {});
  const loaded = await loadPrefs();
  if (loaded && (!loaded.timezone || loaded.timezone === "UTC")) {
    const local = Intl.DateTimeFormat().resolvedOptions().timeZone;
    if (local && local !== loaded.timezone) {
      await save({ timezone: local });
    }
  }
});

async function save(patch: Partial<Preferences>) {
  try {
    await savePrefs(patch);
    if (patch.theme) colorMode.preference = patch.theme;
  } catch {
    toast.add({ title: "Could not save preferences", color: "error" });
  }
}

async function onImportFile(event: Event) {
  const file = (event.target as HTMLInputElement).files?.[0];
  if (!file) return;
  importing.value = true;
  try {
    const form = new FormData();
    form.append("file", file);
    const result = await apiFetch<{ habits_created: number; entries_imported: number }>(
      "/import/csv",
      { method: "POST", body: form },
    );
    toast.add({
      title: "Import complete",
      description: `${result.habits_created} habits created, ${result.entries_imported} entries imported.`,
      color: "success",
    });
  } catch {
    toast.add({ title: "Import failed", description: "Check the archive format.", color: "error" });
  } finally {
    importing.value = false;
    if (fileInput.value) fileInput.value.value = "";
  }
}

const botLink = computed(() => (botUsername ? `https://t.me/${botUsername}?start=link` : null));
</script>

<template>
  <UDashboardPanel id="settings">
    <template #header>
      <UDashboardNavbar title="Settings" :toggle="false">
        <template #leading>
          <UDashboardSidebarCollapse />
        </template>
      </UDashboardNavbar>
    </template>

    <template #body>
      <div v-if="prefs" class="mx-auto flex w-full max-w-2xl flex-col gap-6">
        <NuxtLink v-if="isAdmin" to="/app/admin" class="lg:hidden">
          <UCard class="hover:ring-primary transition hover:ring-2">
            <div class="flex items-center gap-3">
              <UIcon name="i-lucide-shield" class="size-5 text-primary" />
              <span class="flex-1 font-semibold text-highlighted">Admin panel</span>
              <UIcon name="i-lucide-chevron-right" class="size-4 text-muted" />
            </div>
          </UCard>
        </NuxtLink>

        <UCard>
          <template #header>
            <p class="font-semibold text-highlighted">Appearance & tracking</p>
          </template>
          <div class="flex flex-col gap-5">
            <UFormField label="Theme">
              <USelect
                :model-value="prefs.theme"
                :items="[
                  { label: 'System', value: 'system' },
                  { label: 'Light', value: 'light' },
                  { label: 'Dark', value: 'dark' },
                ]"
                class="w-40"
                @update:model-value="(v: any) => save({ theme: v })"
              />
            </UFormField>
            <UFormField label="First day of week">
              <USelect
                :model-value="prefs.first_weekday"
                :items="WEEKDAYS.map((label, value) => ({ label, value }))"
                class="w-40"
                @update:model-value="(v: any) => save({ first_weekday: v })"
              />
            </UFormField>
            <UFormField label="Timezone" description="Sets reminder times and when a day ends.">
              <USelectMenu
                :model-value="prefs.timezone"
                :items="TIMEZONES"
                class="w-64"
                @update:model-value="(v: any) => save({ timezone: v })"
              />
            </UFormField>
            <USwitch
              :model-value="prefs.skip_days_enabled"
              label="Skip days"
              description="Tapping a day on a yes/no habit can also mark it as skipped. Skipped days keep your streak."
              @update:model-value="(v: boolean) => save({ skip_days_enabled: v })"
            />
            <USwitch
              :model-value="prefs.show_question_marks"
              label="Question marks"
              description="Show ? on days with no entry, to tell them apart from days marked not done."
              @update:model-value="(v: boolean) => save({ show_question_marks: v })"
            />
          </div>
        </UCard>

        <UCard>
          <template #header>
            <p class="font-semibold text-highlighted">Telegram bot</p>
          </template>
          <div class="flex items-center justify-between gap-4">
            <div>
              <p class="text-sm font-medium text-default">Bot connection</p>
              <p class="text-sm text-muted">
                {{
                  auth.user?.bot_linked
                    ? "Connected. The bot can send you reminders and exports."
                    : "Open the bot and send /start to connect it."
                }}
              </p>
            </div>
            <UBadge v-if="auth.user?.bot_linked" color="success" variant="subtle" icon="i-lucide-check">
              Connected
            </UBadge>
            <UButton
              v-else-if="botLink"
              :to="botLink"
              target="_blank"
              icon="i-lucide-send"
              label="Connect bot"
            />
            <UBadge v-else color="neutral" variant="subtle">Bot not configured</UBadge>
          </div>
        </UCard>

        <UCard>
          <template #header>
            <p class="font-semibold text-highlighted">Data</p>
          </template>
          <div class="flex flex-col gap-4">
            <div class="flex flex-wrap gap-2">
              <UButton
                icon="i-lucide-download"
                label="Export CSV (Loop format)"
                variant="subtle"
                :loading="sending"
                @click="sendToTelegram('/export/csv')"
              />
              <UButton
                icon="i-lucide-download"
                label="Export Excel"
                variant="subtle"
                :loading="sending"
                @click="sendToTelegram('/export/xlsx')"
              />
            </div>
            <p class="text-xs text-muted">Exports are delivered to your Telegram chat by the bot.</p>
            <div>
              <UButton
                icon="i-lucide-upload"
                :label="importing ? 'Importing…' : 'Import CSV archive'"
                :loading="importing"
                color="neutral"
                variant="subtle"
                @click="fileInput?.click()"
              />
              <input ref="fileInput" type="file" accept=".zip" class="hidden" @change="onImportFile" />
              <p class="mt-2 text-xs text-muted">
                Accepts HabitFlow / Loop CSV ZIP archives. Existing habits are matched by name.
              </p>
            </div>
          </div>
        </UCard>


      </div>
    </template>
  </UDashboardPanel>
</template>
