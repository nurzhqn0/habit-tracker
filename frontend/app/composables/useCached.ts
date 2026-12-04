/** A cached request for a page. `data` is the last result for the key (undefined
 *  until the first fetch lands), `loading` is true only while there is nothing
 *  to show, and `refresh()` refetches quietly and rethrows on failure. Writing
 *  to `data` updates the cache at once. */
export function useCached<T>(key: MaybeRefOrGetter<string>, fetcher: () => Promise<T>) {
  const cache = useCacheStore();
  const pending = ref(true);

  const data = computed<T | undefined>({
    get: () => cache.get<T>(toValue(key)),
    set: (value) => cache.set(toValue(key), value),
  });
  const loading = computed(() => data.value === undefined && pending.value);

  async function refresh() {
    pending.value = true;
    try {
      return await cache.revalidate(toValue(key), fetcher);
    } finally {
      pending.value = false;
    }
  }

  return { data, loading, refresh };
}
