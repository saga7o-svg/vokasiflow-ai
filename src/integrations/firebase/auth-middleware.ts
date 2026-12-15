import { createMiddleware } from "@tanstack/react-start";
import type { DecodedIdToken } from "firebase-admin/auth";
import type { Firestore } from "firebase-admin/firestore";

export interface FirebaseAuthContext {
  db: Firestore;
  userId: string;
  claims: DecodedIdToken;
}

export async function verifyAppCheckIfEnforced(
  getRequestHeader: (name: string) => string | undefined,
): Promise<void> {
  const enforce = process.env["ENFORCE_FIREBASE_APP_CHECK"] === "true";
  const token = getRequestHeader("x-firebase-appcheck")?.trim();

  if (!token) {
    if (enforce) {
      throw new Error("Forbidden: App Check verification failed");
    }
    return;
  }

  try {
    const { getAdminAppCheck } = await import("./admin.server");
    await getAdminAppCheck().verifyToken(token);
  } catch (err) {
    if (enforce) {
      throw new Error("Forbidden: App Check verification failed");
    }
    console.warn("App Check token verification warning (monitor mode):", err);
  }
}

export const requireFirebaseAuth = createMiddleware({ type: "function" }).server(
  async ({ next }) => {
    const { getRequestHeader } = await import("@tanstack/react-start/server");
    await verifyAppCheckIfEnforced(getRequestHeader);

    const authHeader = getRequestHeader("authorization");
    if (!authHeader) {
      throw new Error("Unauthorized: No authorization header provided");
    }
    if (!authHeader.startsWith("Bearer ")) {
      throw new Error("Unauthorized: Only Bearer tokens are supported");
    }

    const token = authHeader.slice("Bearer ".length).trim();
    if (!token || token.split(".").length !== 3) {
      throw new Error("Unauthorized: Invalid token");
    }

    const { getAdminAuth, getAdminDb } = await import("./admin.server");
    const adminAuth = getAdminAuth();
    const db = getAdminDb();

    let decoded: DecodedIdToken;
    try {
      decoded = await adminAuth.verifyIdToken(token);
    } catch {
      throw new Error("Unauthorized: Invalid or expired token");
    }

    if (!decoded?.uid) {
      throw new Error("Unauthorized: No user ID found in token");
    }

    return next({
      context: {
        db,
        adminAuth,
        userId: decoded.uid,
        claims: decoded,
      },
    });
  },
);
