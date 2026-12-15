import { createMiddleware } from "@tanstack/react-start";
import { getFirebaseAppCheckToken, getFirebaseAuth } from "./client";

// Registered as global `functionMiddleware` in `src/start.ts`;
// attaches the Firebase Auth ID token (and optional App Check token) to TanStack Start serverFn RPC requests.
export const attachFirebaseAuth = createMiddleware({ type: "function" }).client(
  async ({ next }) => {
    if (typeof window === "undefined") {
      return next({ headers: {} });
    }
    const auth = getFirebaseAuth();
    await auth.authStateReady();
    const [token, appCheckToken] = await Promise.all([
      auth.currentUser ? auth.currentUser.getIdToken() : Promise.resolve(null),
      getFirebaseAppCheckToken(),
    ]);
    const headers: Record<string, string> = {};
    if (token) headers["Authorization"] = `Bearer ${token}`;
    if (appCheckToken) headers["X-Firebase-AppCheck"] = appCheckToken;
    return next({ headers });
  },
);
