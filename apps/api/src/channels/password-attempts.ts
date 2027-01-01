const MAX_FAILS = 8;
const WINDOW_MS = 10 * 60_000;
const MAX_KEYS = 20_000;

/** Kanal şifresini deneme-yanılma ile bulmaya karşı: 10 dakikada en fazla 8 yanlış */
export class PasswordAttemptLimiter {
  private readonly fails = new Map<string, { count: number; until: number }>();

  /** Beklenecek saniye; deneyebilirse 0 */
  retryAfter(key: string, now = Date.now()): number {
    const rec = this.fails.get(key);
    if (!rec || rec.until <= now || rec.count < MAX_FAILS) return 0;
    return Math.ceil((rec.until - now) / 1000);
  }

  fail(key: string, now = Date.now()): void {
    const rec = this.fails.get(key);
    const live = rec && rec.until > now ? rec : { count: 0, until: now + WINDOW_MS };
    if (this.fails.size >= MAX_KEYS) this.prune(now);
    this.fails.set(key, { count: live.count + 1, until: live.until });
  }

  clear(key: string): void {
    this.fails.delete(key);
  }

  private prune(now: number): void {
    for (const [k, v] of this.fails) if (v.until <= now) this.fails.delete(k);
  }
}
