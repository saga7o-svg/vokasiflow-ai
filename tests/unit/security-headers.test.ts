import { describe, it } from "node:test";
import assert from "node:assert/strict";

import {
  buildContentSecurityPolicy,
  generateCspNonce,
  SECURITY_HEADERS,
} from "../../src/server/security/csp.server.ts";

describe("csp.server", () => {
  it("generates unique 128-bit base64 nonces", () => {
    const n1 = generateCspNonce();
    const n2 = generateCspNonce();
    assert.notEqual(n1, n2);
    assert.equal(Buffer.from(n1, "base64").length, 16);
    assert.equal(Buffer.from(n2, "base64").length, 16);
  });

  it("builds strict nonce CSP without unsafe-eval or script unsafe-inline", () => {
    const nonce = "testNonce123==";
    const csp = buildContentSecurityPolicy(nonce);

    assert.ok(csp.includes(`script-src 'self' 'nonce-${nonce}'`));
    assert.ok(!csp.includes("'unsafe-eval'"));
    const scriptSrcDirective = csp
      .split(";")
      .map((s) => s.trim())
      .find((s) => s.startsWith("script-src "));
    assert.ok(scriptSrcDirective);
    assert.ok(!scriptSrcDirective.includes("'unsafe-inline'"));

    assert.ok(csp.includes("object-src 'none'"));
    assert.ok(csp.includes("frame-ancestors 'none'"));
    assert.ok(csp.includes("base-uri 'self'"));
    assert.ok(csp.includes("form-action 'self'"));
    assert.ok(csp.includes("https://firebaseappcheck.googleapis.com"));
    assert.ok(csp.includes("https://accounts.google.com"));
    assert.ok(csp.includes("https://maps.google.com"));
    assert.ok(csp.includes("https://www.recaptcha.net"));
  });

  it("configures hardened response headers without X-XSS-Protection", () => {
    assert.equal(Object.hasOwn(SECURITY_HEADERS, "X-XSS-Protection"), false);
    assert.equal(SECURITY_HEADERS["Cross-Origin-Opener-Policy"], "same-origin-allow-popups");
    assert.equal(SECURITY_HEADERS["Cross-Origin-Resource-Policy"], "same-origin");
    assert.equal(
      SECURITY_HEADERS["Strict-Transport-Security"],
      "max-age=63072000; includeSubDomains; preload",
    );
    assert.equal(SECURITY_HEADERS["X-Frame-Options"], "DENY");
    assert.equal(SECURITY_HEADERS["X-Content-Type-Options"], "nosniff");
  });
});
