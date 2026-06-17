// Minimal in-memory fixed-window rate limiter. Good enough for a single-instance
// MVP. For multi-instance production, swap this for Redis / Upstash.

type Bucket = { count: number; resetAt: number };

const buckets = new Map<string, Bucket>();

// Periodically drop expired buckets so the map can't grow without bound.
const GC_INTERVAL = 5 * 60 * 1000;
let lastGc = Date.now();

export type RateLimitResult = {
  ok: boolean;
  remaining: number;
  resetAt: number;
};

export function rateLimit(
  key: string,
  max: number,
  windowMs: number,
): RateLimitResult {
  const now = Date.now();
  if (now - lastGc > GC_INTERVAL) {
    for (const [k, b] of buckets) if (b.resetAt <= now) buckets.delete(k);
    lastGc = now;
  }

  const existing = buckets.get(key);
  if (!existing || existing.resetAt <= now) {
    const resetAt = now + windowMs;
    buckets.set(key, { count: 1, resetAt });
    return { ok: true, remaining: max - 1, resetAt };
  }

  existing.count += 1;
  const ok = existing.count <= max;
  return {
    ok,
    remaining: Math.max(0, max - existing.count),
    resetAt: existing.resetAt,
  };
}

// Best-effort client-IP extraction from a Next.js request.
export function getClientIp(req: Request): string {
  const h = req.headers;
  const fwd = h.get("x-forwarded-for");
  if (fwd) return fwd.split(",")[0]!.trim();
  return (
    h.get("x-real-ip") ??
    h.get("cf-connecting-ip") ??
    "unknown"
  );
}
