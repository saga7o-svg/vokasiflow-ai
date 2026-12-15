import { beforeEach, describe, it } from "node:test";
import assert from "node:assert/strict";

import {
  assertRateLimit,
  checkRateLimit,
  getClientIpFromHeaders,
  resetRateLimitStore,
} from "../../src/server/security/rate-limit.server.ts";

describe("rate-limit.server", () => {
  beforeEach(() => {
    resetRateLimitStore();
  });

  it("allows requests up to maxRequests within window and blocks excess", () => {
    const t0 = 1_000_000;
    const r1 = checkRateLimit("user:1", { maxRequests: 3, windowMs: 60_000, now: t0 });
    const r2 = checkRateLimit("user:1", { maxRequests: 3, windowMs: 60_000, now: t0 + 100 });
    const r3 = checkRateLimit("user:1", { maxRequests: 3, windowMs: 60_000, now: t0 + 200 });
    const r4 = checkRateLimit("user:1", { maxRequests: 3, windowMs: 60_000, now: t0 + 300 });

    assert.equal(r1.allowed, true);
    assert.equal(r1.remaining, 2);
    assert.equal(r2.allowed, true);
    assert.equal(r2.remaining, 1);
    assert.equal(r3.allowed, true);
    assert.equal(r3.remaining, 0);
    assert.equal(r4.allowed, false);
    assert.equal(r4.remaining, 0);
    assert.ok(r4.retryAfterSeconds > 0);
  });

  it("allows requests again once windowMs elapses", () => {
    const t0 = 2_000_000;
    checkRateLimit("user:2", { maxRequests: 2, windowMs: 10_000, now: t0 });
    checkRateLimit("user:2", { maxRequests: 2, windowMs: 10_000, now: t0 + 1_000 });
    const blocked = checkRateLimit("user:2", { maxRequests: 2, windowMs: 10_000, now: t0 + 2_000 });
    assert.equal(blocked.allowed, false);

    const afterFirstExpired = checkRateLimit("user:2", {
      maxRequests: 2,
      windowMs: 10_000,
      now: t0 + 10_001,
    });
    assert.equal(afterFirstExpired.allowed, true);
    assert.equal(afterFirstExpired.remaining, 0);

    const afterAllExpired = checkRateLimit("user:2", {
      maxRequests: 2,
      windowMs: 10_000,
      now: t0 + 21_000,
    });
    assert.equal(afterAllExpired.allowed, true);
    assert.equal(afterAllExpired.remaining, 1);
  });

  it("isolates distinct rate-limit keys", () => {
    const t0 = 3_000_000;
    checkRateLimit("key:a", { maxRequests: 1, windowMs: 60_000, now: t0 });
    const blockedA = checkRateLimit("key:a", { maxRequests: 1, windowMs: 60_000, now: t0 + 10 });
    const allowedB = checkRateLimit("key:b", { maxRequests: 1, windowMs: 60_000, now: t0 + 10 });

    assert.equal(blockedA.allowed, false);
    assert.equal(allowedB.allowed, true);
  });

  it("evicts oldest keys when exceeding MAX_BUCKETS without throwing", () => {
    const t0 = 4_000_000;
    for (let i = 0; i < 5_005; i++) {
      const res = checkRateLimit(`bulk:${i}`, { maxRequests: 1, windowMs: 60_000, now: t0 + i });
      assert.equal(res.allowed, true);
    }
    // Oldest entry ("bulk:0") was evicted once capacity hit 5000, so it is treated as fresh
    const reAdded = checkRateLimit("bulk:0", { maxRequests: 1, windowMs: 60_000, now: t0 + 6_000 });
    assert.equal(reAdded.allowed, true);
  });

  it("assertRateLimit throws an explanatory Bahasa Indonesia error when blocked", () => {
    const t0 = 5_000_000;
    assertRateLimit("fn:ai:u1", { maxRequests: 1, windowMs: 60_000, now: t0 });
    assert.throws(
      () => assertRateLimit("fn:ai:u1", { maxRequests: 1, windowMs: 60_000, now: t0 + 500 }),
      /Terlalu banyak permintaan/,
    );
  });

  it("extracts client IP safely from proxy headers", () => {
    assert.equal(
      getClientIpFromHeaders((name) =>
        name === "x-vercel-forwarded-for"
          ? "203.0.113.10, 10.0.0.1"
          : name === "x-forwarded-for"
            ? "198.51.100.2"
            : undefined,
      ),
      "203.0.113.10",
    );
    assert.equal(
      getClientIpFromHeaders((name) =>
        name === "x-forwarded-for" ? "198.51.100.2, 10.0.0.2" : undefined,
      ),
      "198.51.100.2",
    );
    assert.equal(
      getClientIpFromHeaders((name) => (name === "x-real-ip" ? "192.0.2.5" : undefined)),
      "192.0.2.5",
    );
    assert.equal(
      getClientIpFromHeaders(() => undefined),
      "unknown",
    );
  });
});
