import { defineStore } from "pinia";
import { statusOf } from "~/services/api/client";

type Outcome = "applied" | "edited" | "stale";

/** In-memory stale-while-revalidate cache, one entry per request key. Never
 *  persisted. Cleared on logout and when the signed-in user changes.
 *  A write that follows an await only lands if the cache was not cleared, the
 *  key was not edited, and no newer fetch for the key started. */
export const useCacheStore = defineStore("cache", () => {
  const entries = ref<Record<string, unknown>>({});
  const inflight = new Map<string, Promise<unknown>>();
  const versions = new Map<string, number>();
  const latest = new Map<string, number>();
  let epoch = 0;
  let tickets = 0;

  function get<T>(key: string): T | undefined {
    return entries.value[key] as T | undefined;
  }

  /** Marks a key as edited, so a fetch that started before the edit is dropped. */
  function touch(key: string) {
    versions.set(key, (versions.get(key) ?? 0) + 1);
  }

  function set<T>(key: string, value: T) {
    entries.value[key] = value;
    touch(key);
  }

  /** Removes a key and every `key/...` below it. */
  function evict(key: string) {
    for (const name of Object.keys(entries.value)) {
      if (name === key || name.startsWith(`${key}/`)) {
        delete entries.value[name];
        touch(name);
      }
    }
  }

  function session() {
    return epoch;
  }

  /** Returns a check that stays true until the cache is cleared or the key is edited. */
  function mark(key: string): () => boolean {
    const started = epoch;
    const version = versions.get(key) ?? 0;
    return () => epoch === started && (versions.get(key) ?? 0) === version;
  }

  /** Fetches, then hands the result to `apply` unless the write is out of date.
   *  "edited" means only an edit got in the way, so a caller whose result
   *  matters can fetch again. */
  async function fetchInto<T>(
    key: string,
    fetcher: () => Promise<T>,
    apply: (value: T) => void,
  ): Promise<{ value: T; outcome: Outcome }> {
    const started = epoch;
    const version = versions.get(key) ?? 0;
    const ticket = ++tickets;
    latest.set(key, ticket);
    const value = await fetcher();
    if (epoch !== started || latest.get(key) !== ticket) return { value, outcome: "stale" };
    if ((versions.get(key) ?? 0) !== version) return { value, outcome: "edited" };
    apply(value);
    touch(key);
    return { value, outcome: "applied" };
  }

  /** Fetches and stores the result. A failure keeps the cached value on screen,
   *  unless the server says the thing is gone (403, 404). */
  async function revalidate<T>(key: string, fetcher: () => Promise<T>): Promise<T> {
    try {
      return (await fetchInto(key, fetcher, (value) => (entries.value[key] = value))).value;
    } catch (error) {
      const status = statusOf(error);
      const cached = get<T>(key);
      if (cached === undefined || status === 403 || status === 404) throw error;
      return cached;
    }
  }

  /** Cached value if any, else one shared fetch for concurrent callers. */
  function ensure<T>(key: string, fetcher: () => Promise<T>): Promise<T> {
    const hit = get<T>(key);
    if (hit !== undefined) return Promise.resolve(hit);
    let request = inflight.get(key) as Promise<T> | undefined;
    if (!request) {
      const own: Promise<T> = revalidate(key, fetcher).finally(() => {
        if (inflight.get(key) === own) inflight.delete(key);
      });
      request = own;
      inflight.set(key, own);
    }
    return request;
  }

  function clear() {
    epoch++;
    entries.value = {};
    inflight.clear();
    versions.clear();
    latest.clear();
  }

  return { entries, get, set, touch, evict, session, mark, fetchInto, revalidate, ensure, clear };
});
