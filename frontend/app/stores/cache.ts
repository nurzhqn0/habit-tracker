import { defineStore } from "pinia";

/** In-memory stale-while-revalidate cache, one entry per request key. Never
 *  persisted. Cleared on logout and when the signed-in user changes. */
export const useCacheStore = defineStore("cache", () => {
  const entries = ref<Record<string, unknown>>({});
  const inflight = new Map<string, Promise<unknown>>();
  let epoch = 0;

  function get<T>(key: string): T | undefined {
    return entries.value[key] as T | undefined;
  }

  function set<T>(key: string, value: T) {
    entries.value[key] = value;
  }

  /** Fetches and stores the result. A result that lands after `clear()` is dropped. */
  async function revalidate<T>(key: string, fetcher: () => Promise<T>): Promise<T> {
    const started = epoch;
    const value = await fetcher();
    if (epoch === started) entries.value[key] = value;
    return value;
  }

  /** Cached value if any, else one shared fetch for concurrent callers. */
  function ensure<T>(key: string, fetcher: () => Promise<T>): Promise<T> {
    const hit = get<T>(key);
    if (hit !== undefined) return Promise.resolve(hit);
    let request = inflight.get(key) as Promise<T> | undefined;
    if (!request) {
      request = revalidate(key, fetcher).finally(() => inflight.delete(key));
      inflight.set(key, request);
    }
    return request;
  }

  function clear() {
    epoch++;
    entries.value = {};
    inflight.clear();
  }

  return { entries, get, set, revalidate, ensure, clear };
});
