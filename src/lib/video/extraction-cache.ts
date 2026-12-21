export class ExtractionCache<T> {
  private entries = new Map<string, { expires: number; result: Promise<T> }>();

  private now: () => number;

  constructor(now: () => number = Date.now) {
    this.now = now;
  }

  get(key: string, extract: () => Promise<T>, ttl = 10 * 60 * 1000): Promise<T> {
    const cached = this.entries.get(key);
    if (cached && cached.expires > this.now()) return cached.result;
    for (const [entryKey, entry] of Array.from(this.entries)) {
      if (entry.expires <= this.now()) this.entries.delete(entryKey);
    }
    if (this.entries.size >= 32) {
      const oldest = this.entries.keys().next().value;
      if (oldest !== undefined) this.entries.delete(oldest);
    }
    const entry = { expires: Infinity, result: Promise.resolve().then(extract) };
    this.entries.set(key, entry);
    entry.result = entry.result.then(
      (value) => {
        entry.expires = this.now() + ttl;
        return value;
      },
      (error) => {
        // Brief cooldown prevents repeated rejected-session requests.
        entry.expires = this.now() + 30_000;
        throw error;
      },
    );
    return entry.result;
  }
}
