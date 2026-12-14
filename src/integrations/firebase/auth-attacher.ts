import { createMiddleware } from "@tanstack/react-start";
import { getFirebaseAuth } from "./client";

// Registered as global `functionMiddleware` in `src/start.ts`;
// attaches the Firebase Auth ID token to TanStack Start serverFn RPC requests.
export const attachFirebaseAuth = createMiddleware({ type: "function" }).client(
  async ({ next }) => {
    if (typeof window === "undefined") {
      return next({ headers: {} });
    }
    const auth = getFirebaseAuth();
    await auth.authStateReady();
    const token = auth.currentUser ? await auth.currentUser.getIdToken() : null;
    return next({
      headers: token ? { Authorization: `Bearer ${token}` } : {},
    });
  },
);
