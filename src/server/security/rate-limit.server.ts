const MAX_BUCKETS = 5000;

interface RateLimitBucket {
  timestamps: number[];
  windowMs: number;
}

const buckets = new Map<string, RateLimitBucket>();

export interface RateLimitOptions {
  maxRequests: number;
  windowMs: number;
  now?: number;
}

export interface RateLimitResult {
  allowed: boolean;
  remaining: number;
  retryAfterSeconds: number;
}

function pruneExpiredBuckets(now: number): void {
  for (const [key, bucket] of buckets.entries()) {
    const cutoff = now - bucket.windowMs;
    const recent = bucket.timestamps.filter((ts) => ts > cutoff);
    if (recent.length === 0) {
      buckets.delete(key);
    } else if (recent.length !== bucket.timestamps.length) {
      bucket.timestamps = recent;
    }
  }
}

function evictIfAtCapacity(incomingKey: string, now: number): void {
  if (buckets.has(incomingKey) || buckets.size < MAX_BUCKETS) return;
  pruneExpiredBuckets(now);
  while (buckets.size >= MAX_BUCKETS) {
    const oldestKey = buckets.keys().next().value;
    if (oldestKey === undefined) break;
    buckets.delete(oldestKey);
  }
}

/**
 * Evaluates a sliding-window rate limit for the given key without unbounded memory growth.
 */
export function checkRateLimit(key: string, options: RateLimitOptions): RateLimitResult {
  const now = options.now ?? Date.now();
  const { maxRequests, windowMs } = options;

  evictIfAtCapacity(key, now);

  const existing = buckets.get(key);
  const cutoff = now - windowMs;
  const activeTimestamps = existing ? existing.timestamps.filter((ts) => ts > cutoff) : [];

  if (activeTimestamps.length >= maxRequests) {
    const oldestActive = activeTimestamps[0] ?? now;
    const retryAfterMs = Math.max(1000, oldestActive + windowMs - now);
    // Refresh insertion order cleanly and retain bounded timestamps
    buckets.delete(key);
    buckets.set(key, { timestamps: activeTimestamps, windowMs });
    return {
      allowed: false,
      remaining: 0,
      retryAfterSeconds: Math.ceil(retryAfterMs / 1000),
    };
  }

  activeTimestamps.push(now);
  buckets.delete(key);
  buckets.set(key, { timestamps: activeTimestamps, windowMs });

  return {
    allowed: true,
    remaining: Math.max(0, maxRequests - activeTimestamps.length),
    retryAfterSeconds: 0,
  };
}

/**
 * Throws a rate-limit Error in Bahasa Indonesia if the caller exceeds maxRequests in windowMs.
 */
export function assertRateLimit(
  key: string,
  options: RateLimitOptions & { message?: string },
): void {
  const result = checkRateLimit(key, options);
  if (!result.allowed) {
    throw new Error(
      options.message ??
        `Terlalu banyak permintaan. Silakan tunggu ${result.retryAfterSeconds} detik sebelum mencoba lagi.`,
    );
  }
}

/**
 * Extracts the best-effort client IP address from reverse proxy / Vercel request headers.
 */
export function getClientIpFromHeaders(getHeader: (name: string) => string | undefined): string {
  const vercelFwd = getHeader("x-vercel-forwarded-for");
  if (vercelFwd) {
    const first = vercelFwd.split(",")[0]?.trim();
    if (first) return first;
  }

  const xff = getHeader("x-forwarded-for");
  if (xff) {
    const first = xff.split(",")[0]?.trim();
    if (first) return first;
  }

  const realIp = getHeader("x-real-ip")?.trim();
  if (realIp) return realIp;

  return "unknown";
}

/**
 * Clears all in-memory rate limit buckets (intended for unit tests).
 */
export function resetRateLimitStore(): void {
  buckets.clear();
}
