function createMiddlewarePolyfill(
  options?: Record<string, unknown>,
  __opts?: Record<string, unknown>,
): Record<string, unknown> {
  const resolvedOptions: Record<string, unknown> = {
    type: "request",
    ...(__opts || options),
  };
  const setValidator = (validator: unknown) =>
    createMiddlewarePolyfill(
      {},
      Object.assign(resolvedOptions, { validator, inputValidator: validator }),
    );
  return {
    options: resolvedOptions,
    middleware: (middleware: unknown) =>
      createMiddlewarePolyfill({}, Object.assign(resolvedOptions, { middleware })),
    validator: setValidator,
    inputValidator: setValidator,
    client: (client: unknown) =>
      createMiddlewarePolyfill({}, Object.assign(resolvedOptions, { client })),
    server: (server: unknown) =>
      createMiddlewarePolyfill({}, Object.assign(resolvedOptions, { server })),
  };
}

const g = globalThis as Record<string, unknown>;
if (typeof g["createMiddleware"] !== "function") {
  g["createMiddleware"] = createMiddlewarePolyfill;
}

import "./lib/error-capture";

import { consumeLastCapturedError } from "./lib/error-capture";
import { renderErrorPage } from "./lib/error-page";

type ServerEntry = {
  fetch: (request: Request, env: unknown, ctx: unknown) => Promise<Response> | Response;
};

let serverEntryPromise: Promise<ServerEntry> | undefined;

async function getServerEntry(): Promise<ServerEntry> {
  if (!serverEntryPromise) {
    serverEntryPromise = import("@tanstack/react-start/server-entry").then(
      (m) => (m.default ?? m) as ServerEntry,
    );
  }
  return serverEntryPromise;
}

// h3 swallows in-handler throws into a normal 500 Response with body
// {"unhandled":true,"message":"HTTPError"} — try/catch alone never fires for those.
async function normalizeCatastrophicSsrResponse(response: Response): Promise<Response> {
  if (response.status < 500) return response;
  const contentType = response.headers.get("content-type") ?? "";
  if (!contentType.includes("application/json")) return response;

  const body = await response.clone().text();
  if (!isH3SwallowedErrorBody(body)) return response;

  console.error(consumeLastCapturedError() ?? new Error(`h3 swallowed SSR error: ${body}`));
  return new Response(renderErrorPage(), {
    status: 500,
    headers: { "content-type": "text/html; charset=utf-8" },
  });
}

function isH3SwallowedErrorBody(body: string): boolean {
  try {
    const payload = JSON.parse(body) as { unhandled?: unknown; message?: unknown };
    return payload.unhandled === true && payload.message === "HTTPError";
  } catch {
    return false;
  }
}

function attachSecurityHeaders(response: Response): Response {
  const headers = new Headers(response.headers);
  if (!headers.has("X-Content-Type-Options")) headers.set("X-Content-Type-Options", "nosniff");
  if (!headers.has("X-Frame-Options")) headers.set("X-Frame-Options", "DENY");
  if (!headers.has("Referrer-Policy"))
    headers.set("Referrer-Policy", "strict-origin-when-cross-origin");
  if (!headers.has("Permissions-Policy")) {
    headers.set("Permissions-Policy", "camera=(), microphone=(), geolocation=(), payment=()");
  }
  return new Response(response.body, {
    status: response.status,
    statusText: response.statusText,
    headers,
  });
}

export default {
  async fetch(request: Request, env: unknown, ctx: unknown) {
    try {
      const handler = await getServerEntry();
      const rawResponse = await handler.fetch(request, env, ctx);
      const normalized = await normalizeCatastrophicSsrResponse(rawResponse);
      return attachSecurityHeaders(normalized);
    } catch (error: unknown) {
      console.error(error);
      const msg = error instanceof Error ? error.message : String(error);
      const errResponse = new Response(renderErrorPage(msg), {
        status: 500,
        headers: { "content-type": "text/html; charset=utf-8" },
      });
      return attachSecurityHeaders(errResponse);
    }
  },
};
