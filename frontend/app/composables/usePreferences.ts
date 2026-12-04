import type { Preferences } from "~~/shared/types/api";
import { apiFetch } from "~/services/api/client";

const KEY = "me/preferences";

/** The signed-in user's preferences, fetched once and shared by every page. */
export function usePreferences() {
  const cache = useCacheStore();
  const prefs = computed(() => cache.get<Preferences>(KEY) ?? null);

  async function load() {
    return cache.ensure(KEY, () => apiFetch<Preferences>("/me/preferences")).catch(() => null);
  }

  async function save(patch: Partial<Preferences>) {
    const previous = prefs.value;
    if (previous) cache.set(KEY, { ...previous, ...patch });
    const untouched = cache.mark(KEY);
    try {
      const saved = await apiFetch<Preferences>("/me/preferences", { method: "PATCH", body: patch });
      if (untouched()) cache.set(KEY, saved);
      return saved;
    } catch (error) {
      if (previous && untouched()) cache.set(KEY, previous);
      throw error;
    }
  }

  return { prefs, load, save };
}
