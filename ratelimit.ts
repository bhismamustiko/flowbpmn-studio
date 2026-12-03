/** Pembatas sederhana di memori. Catatan: setiap instance server punya hitungannya sendiri, jadi ini pengaman tambahan, bukan satu-satunya. */
export function createLimiter(limit: number, windowMs: number, now: () => number = Date.now) {
  const hits = new Map<string, number[]>();
  const live = (key: string) => {
    const t = now();
    const arr = (hits.get(key) ?? []).filter((x) => t - x < windowMs);
    hits.set(key, arr);
    return arr;
  };
  return {
    check(key: string): { ok: true } | { ok: false; retryAfterSec: number } {
      const arr = live(key);
      return arr.length < limit ? { ok: true } : { ok: false, retryAfterSec: Math.max(1, Math.ceil((windowMs - (now() - arr[0])) / 1000)) };
    },
    add(key: string) {
      if (hits.size > 5000) hits.clear();
      live(key).push(now());
    },
  };
}
export type Limiter = ReturnType<typeof createLimiter>;
