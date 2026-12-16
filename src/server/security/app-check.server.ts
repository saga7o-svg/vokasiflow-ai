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
    const { getAdminAppCheck } = await import("@/integrations/firebase/admin.server");
    await getAdminAppCheck().verifyToken(token);
  } catch (err) {
    if (enforce) {
      throw new Error("Forbidden: App Check verification failed");
    }
    console.warn("App Check token verification warning (monitor mode):", err);
  }
}
