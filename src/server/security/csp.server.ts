import { randomBytes } from "node:crypto";

/**
 * Generates a cryptographically random 128-bit base64 nonce for per-request CSP.
 */
export function generateCspNonce(): string {
  return randomBytes(16).toString("base64");
}

/**
 * Builds a strict Content-Security-Policy header using a per-request nonce for scripts.
 * Avoids 'unsafe-inline' and 'unsafe-eval' in script-src while allowing Firebase Auth,
 * Google Sign-In, reCAPTCHA / App Check, Google Fonts, and Leaflet map tiles.
 */
export function buildContentSecurityPolicy(nonce: string): string {
  return [
    "default-src 'self'",
    `script-src 'self' 'nonce-${nonce}' https://apis.google.com https://www.gstatic.com https://www.google.com https://www.recaptcha.net`,
    "style-src 'self' 'unsafe-inline' https://fonts.googleapis.com",
    "font-src 'self' https://fonts.gstatic.com data:",
    "img-src 'self' data: https: blob:",
    "connect-src 'self' https://identitytoolkit.googleapis.com https://securetoken.googleapis.com https://firebaseappcheck.googleapis.com https://*.firebaseapp.com https://apis.google.com https://accounts.google.com https://www.google.com https://www.recaptcha.net",
    "frame-src 'self' https://*.firebaseapp.com https://accounts.google.com https://www.google.com https://maps.google.com https://www.recaptcha.net",
    "object-src 'none'",
    "frame-ancestors 'none'",
    "base-uri 'self'",
    "form-action 'self'",
  ].join("; ");
}

/**
 * Standard HTTP security headers attached to SSR & API responses.
 * Cross-Origin-Opener-Policy uses 'same-origin-allow-popups' so Firebase Google Sign-In popup works.
 * Deprecated X-XSS-Protection is intentionally omitted.
 */
export const SECURITY_HEADERS: Readonly<Record<string, string>> = {
  "Strict-Transport-Security": "max-age=63072000; includeSubDomains; preload",
  "X-Content-Type-Options": "nosniff",
  "X-Frame-Options": "DENY",
  "Referrer-Policy": "strict-origin-when-cross-origin",
  "Permissions-Policy": "camera=(), microphone=(), geolocation=(), payment=()",
  "Cross-Origin-Opener-Policy": "same-origin-allow-popups",
  "Cross-Origin-Resource-Policy": "same-origin",
};
