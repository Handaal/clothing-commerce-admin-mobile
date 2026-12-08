const CACHE_TTL_MS = 20_000;

type CacheEntry = { at: number; promise: Promise<unknown> };
const caches = new WeakMap<object, Map<string, CacheEntry>>();

/** Share in-flight/briefly cached reads for one stable tenant client or reporting adapter. */
export function cachedRead<T>(owner: object, key: string, read: () => Promise<T>): Promise<T> {
  let cache = caches.get(owner);
  if (!cache) {
    cache = new Map();
    caches.set(owner, cache);
  }
  const hit = cache.get(key);
  if (hit && Date.now() - hit.at < CACHE_TTL_MS) return hit.promise as Promise<T>;
  const promise = read();
  cache.set(key, { at: Date.now(), promise });
  promise.catch(() => {
    if (cache?.get(key)?.promise === promise) cache.delete(key);
  });
  return promise;
}

/** Silent invalidation for polling; it must not notify polling subscribers recursively. */
export function clearCachedReads(owner: object): void {
  caches.delete(owner);
}
