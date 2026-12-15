import { describe, it, beforeEach } from "node:test";
import assert from "node:assert/strict";

import { decodeGooglePolyline, getKnownCoords } from "../../src/lib/geo-utils.ts";
import {
  assertAdminCaller,
  assertSuperAdminCaller,
  cleanCompanyKey,
  findMatchingCompanyId,
  isDemoEmail,
  isSuperAdminEmail,
  normalizeInternshipStatus,
} from "../../src/server/api/shared.ts";
import {
  clearAllCache,
  getOrFetch,
  invalidateCache,
} from "../../src/server/cache/ttl-cache.server.ts";

describe("geo-utils", () => {
  it("decodes standard Google encoded polyline coordinates", () => {
    const pts = decodeGooglePolyline("_p~iF~ps|U_ulLnnqC_mqNvxq`@");
    assert.equal(pts.length, 3);
    assert.ok(Math.abs(pts[0]![0] - 38.5) < 1e-5);
    assert.ok(Math.abs(pts[0]![1] - -120.2) < 1e-5);
    assert.ok(Math.abs(pts[1]![0] - 40.7) < 1e-5);
    assert.ok(Math.abs(pts[1]![1] - -120.95) < 1e-5);
    assert.ok(Math.abs(pts[2]![0] - 43.252) < 1e-5);
    assert.ok(Math.abs(pts[2]![1] - -126.453) < 1e-5);
  });

  it("resolves known city coordinates and returns null for unknown text", () => {
    assert.deepEqual(getKnownCoords("SMK di Bandung", null), [-6.9175, 107.6191]);
    assert.equal(getKnownCoords("Unknown Mars City"), null);
  });
});

describe("api shared guards and helpers", () => {
  it("enforces admin and super-admin guards", () => {
    assert.throws(() => assertSuperAdminCaller({ isSuperAdmin: false }), /Akses Ditolak/);
    assert.doesNotThrow(() => assertSuperAdminCaller({ isSuperAdmin: true }));
    assert.throws(() => assertAdminCaller({ isAdmin: false }), /Akses Ditolak/);
    assert.doesNotThrow(() => assertAdminCaller({ isAdmin: true }));
  });

  it("identifies demo and super-admin emails accurately", () => {
    assert.equal(isDemoEmail("admin@example.com"), true);
    assert.equal(isDemoEmail("guru@example.com"), true);
    assert.equal(isDemoEmail("user@smk.sch.id"), false);
    assert.equal(isSuperAdminEmail("admin@vokasiflow.ai"), true);
    assert.equal(isSuperAdminEmail("saga7o@example.com"), true);
    assert.equal(isSuperAdminEmail("guru@smk.sch.id"), false);
  });

  it("normalizes internship status abbreviations and labels", () => {
    assert.equal(normalizeInternshipStatus("PP"), "Peserta Pengganti");
    assert.equal(normalizeInternshipStatus("PB"), "Peserta Baru");
    assert.equal(normalizeInternshipStatus("Aktif Magang"), "Aktif Magang");
    assert.equal(normalizeInternshipStatus(null), "Peserta Baru");
  });

  it("matches company codes and prefixes from target PKT strings", () => {
    assert.equal(cleanCompanyKey("PT Kelola Jasa Artha"), "kelolajasaartha");
    const matched = findMatchingCompanyId("KJA - JAKARTA", [
      { id: "c1", name: "PT Kelola Jasa Artha", company_code: "KJA" },
      { id: "c2", name: "PT Abacus Cash Solution", company_code: "ACS" },
    ]);
    assert.equal(matched, "c1");
  });
});

describe("ttl-cache.server", () => {
  beforeEach(() => {
    clearAllCache();
  });

  it("caches resolved values within TTL and avoids duplicate fetches", async () => {
    let calls = 0;
    const fetcher = async () => {
      calls += 1;
      return { ok: true, count: calls };
    };

    const first = await getOrFetch("schools:all", 60_000, fetcher);
    const second = await getOrFetch("schools:all", 60_000, fetcher);
    assert.equal(calls, 1);
    assert.deepEqual(first, second);
  });

  it("coalesces concurrent in-flight calls for the same key", async () => {
    let calls = 0;
    const fetcher = async () => {
      calls += 1;
      await new Promise((r) => setTimeout(r, 15));
      return "coalesced";
    };

    const [a, b] = await Promise.all([
      getOrFetch("companies:enriched", 60_000, fetcher),
      getOrFetch("companies:enriched", 60_000, fetcher),
    ]);
    assert.equal(calls, 1);
    assert.equal(a, "coalesced");
    assert.equal(b, "coalesced");
  });

  it("does not cache rejected promises and invalidates by prefix", async () => {
    let attempts = 0;
    await assert.rejects(
      getOrFetch("flaky:key", 60_000, async () => {
        attempts += 1;
        throw new Error("boom");
      }),
      /boom/,
    );

    const recovered = await getOrFetch("flaky:key", 60_000, async () => {
      attempts += 1;
      return "ok";
    });
    assert.equal(attempts, 2);
    assert.equal(recovered, "ok");

    await getOrFetch("schools:keep", 60_000, async () => "cached-school");
    await getOrFetch("companies:drop", 60_000, async () => "cached-company");
    invalidateCache("companies:");

    let schoolReFetched = false;
    let companyReFetched = false;
    await getOrFetch("schools:keep", 60_000, async () => {
      schoolReFetched = true;
      return "new";
    });
    await getOrFetch("companies:drop", 60_000, async () => {
      companyReFetched = true;
      return "new";
    });
    assert.equal(schoolReFetched, false);
    assert.equal(companyReFetched, true);
  });
});
