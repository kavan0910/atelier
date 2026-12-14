/** Minimal TTL + size-bounded cache (insertion-order eviction). Pure; `now` injectable for tests. */
export class TtlCache<V> {
  private map = new Map<string, { v: V; exp: number }>();
  constructor(private max = 100, private now: () => number = Date.now) {}

  get(key: string): V | undefined {
    const e = this.map.get(key);
    if (!e) return undefined;
    if (e.exp <= this.now()) {
      this.map.delete(key);
      return undefined;
    }
    return e.v;
  }

  set(key: string, v: V, ttlMs: number): void {
    this.map.delete(key);
    this.map.set(key, { v, exp: this.now() + ttlMs });
    while (this.map.size > this.max) this.map.delete(this.map.keys().next().value as string);
  }
}
