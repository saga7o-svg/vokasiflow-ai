import { beforeEach, describe, it } from "node:test";
import assert from "node:assert/strict";
import type { Firestore } from "firebase-admin/firestore";

import { resolveCallerAccess } from "../../src/integrations/firebase/firestore-ops.server.ts";
import {
  clearAllCache,
  getOrFetch,
  invalidateCache,
} from "../../src/server/cache/ttl-cache.server.ts";

describe("quota & resilience fallbacks", () => {
  beforeEach(() => {
    clearAllCache();
  });

  it("resolveCallerAccess falls back to verified claims when Firestore throws RESOURCE_EXHAUSTED", async () => {
    const failingDb = {
      collection: () => ({
        doc: () => ({
          get: async () => {
            throw new Error("8 RESOURCE_EXHAUSTED: Quota exceeded.");
          },
        }),
      }),
    } as unknown as Firestore;

    const guruCaller = await resolveCallerAccess(failingDb, "guru-uid-1", {
      email: "guru1@smkn1.sch.id",
      role: "GURU",
    });
    assert.equal(guruCaller.uid, "guru-uid-1");
    assert.equal(guruCaller.email, "guru1@smkn1.sch.id");
    assert.equal(guruCaller.role, "GURU");
    assert.equal(guruCaller.isAdmin, false);
    assert.equal(guruCaller.schoolId, null);

    const superCaller = await resolveCallerAccess(failingDb, "sa-uid-1", {
      email: "saga7o@example.com",
    });
    assert.equal(superCaller.role, "SUPER_ADMIN");
    assert.equal(superCaller.isAdmin, true);
    assert.equal(superCaller.isSuperAdmin, true);
  });

  it("getOrFetch serves stale value on refresh failure, and rejects if uncached or invalidated", async () => {
    await assert.rejects(
      () =>
        getOrFetch("resilience:first-fail", 1000, async () => {
          throw new Error("8 RESOURCE_EXHAUSTED: Quota exceeded.");
        }),
      /RESOURCE_EXHAUSTED/,
    );

    const v1 = await getOrFetch("resilience:stale", 1, async () => ({ count: 42 }));
    assert.deepEqual(v1, { count: 42 });

    await new Promise((r) => setTimeout(r, 15));

    const stale = await getOrFetch("resilience:stale", 1000, async () => {
      throw new Error("8 RESOURCE_EXHAUSTED: Quota exceeded.");
    });
    assert.deepEqual(stale, { count: 42 });

    invalidateCache("resilience:stale");
    await assert.rejects(
      () =>
        getOrFetch("resilience:stale", 1000, async () => {
          throw new Error("8 RESOURCE_EXHAUSTED: Quota exceeded.");
        }),
      /RESOURCE_EXHAUSTED/,
    );
  });
});
