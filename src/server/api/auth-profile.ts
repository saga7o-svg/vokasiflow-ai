import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { requireFirebaseAuth } from "@/integrations/firebase/auth-middleware";
import { DUMMY_SCHOOLS } from "@/lib/demo-data";
import { assertRateLimit, getClientIpFromHeaders } from "@/server/security/rate-limit.server";
import { getErrCode, getErrMsg, isDemoEmail, isSuperAdminEmail } from "./shared";
import type { ProfileDoc, SchoolDoc } from "./types";

export const getMe = createServerFn({ method: "GET" })
  .middleware([requireFirebaseAuth])
  .handler(async ({ context }) => {
    const { userId, claims } = context;

    const claimEmail = typeof claims?.["email"] === "string" ? claims["email"] : "";
    const claimRole = typeof claims?.["role"] === "string" ? claims["role"].toUpperCase() : "";
    const claimSchoolId =
      typeof claims?.["schoolId"] === "string" && claims["schoolId"].length > 0
        ? claims["schoolId"]
        : null;
    const claimName = typeof claims?.["name"] === "string" ? claims["name"] : "";

    // Zero-Firestore fast-path for demo accounts so Demo login works even under Firestore quota exhaustion.
    const claimEmailLower = claimEmail.toLowerCase().trim();
    if (isDemoEmail(claimEmail)) {
      const isDemoAdmin = claimEmailLower === "admin@example.com";
      const demoSchool = DUMMY_SCHOOLS[0];
      return {
        id: userId,
        name: isDemoAdmin ? "Admin Pusat" : "Guru Pembimbing",
        email: claimEmail,
        phone: null,
        position: isDemoAdmin ? "Administrator Demo" : "Guru Pembimbing Demo",
        schoolId: isDemoAdmin ? null : (demoSchool?.id ?? "demo-school-001"),
        schoolName: isDemoAdmin ? null : (demoSchool?.name ?? "SMK Negeri 1 Surabaya"),
        status: "ACTIVE",
        role: isDemoAdmin ? ("ADMIN" as const) : ("GURU" as const),
        isSuperAdmin: false,
        isDemo: true,
      };
    }

    const { db, recordFirestoreReads, getCachedSchools, getOrFetch } = await (
      await import("./context.server")
    ).getOps();

    return getOrFetch(`me:${userId}`, 120_000, async () => {
      let profile: Record<string, unknown> | null = null;
      let profileReadOk = false;
      try {
        const profSnap = await db.collection("profiles").doc(userId).get();
        recordFirestoreReads("getMe:profile", 1);
        profile = profSnap.exists ? (profSnap.data() as Record<string, unknown>) : null;
        profileReadOk = true;
      } catch (err) {
        console.warn("getMe profile read fallback to claims:", err);
      }

      const userEmail = claimEmail || (profile?.["email"] as string | undefined) || "";
      const isSuperAdmin = isSuperAdminEmail(userEmail) || claims?.["isSuperAdmin"] === true;

      const storedRole = typeof profile?.["role"] === "string" ? profile["role"].toUpperCase() : "";
      const hasAdminFlag =
        isSuperAdmin ||
        storedRole === "ADMIN" ||
        storedRole === "SUPER_ADMIN" ||
        claimRole === "ADMIN" ||
        claimRole === "SUPER_ADMIN";

      const role: "SUPER_ADMIN" | "ADMIN" | "GURU" = isSuperAdmin
        ? "SUPER_ADMIN"
        : hasAdminFlag
          ? "ADMIN"
          : "GURU";

      let currentSchoolId = (profile?.["school_id"] as string | null | undefined) ?? claimSchoolId;
      let schoolName: string | null = null;

      if (Boolean(currentSchoolId) || role === "GURU") {
        try {
          const cachedSchools = await getCachedSchools();
          if (!currentSchoolId && role === "GURU" && profileReadOk) {
            const sorted = [...cachedSchools].sort((a, b) =>
              (a.created_at || "").localeCompare(b.created_at || ""),
            );
            const firstDoc = sorted[0];
            if (firstDoc) {
              currentSchoolId = firstDoc.id;
              const now = new Date().toISOString();
              const initialFields: Record<string, unknown> = {
                id: userId,
                email: userEmail,
                school_id: currentSchoolId,
                updated_at: now,
              };
              if (!profile) {
                initialFields["role"] = role;
                initialFields["status"] = "ACTIVE";
                initialFields["name"] = claimName;
                initialFields["created_at"] = now;
              }
              await db.collection("profiles").doc(userId).set(initialFields, { merge: true });
            }
          }

          if (currentSchoolId) {
            schoolName = cachedSchools.find((s) => s.id === currentSchoolId)?.name ?? null;
            if (!schoolName) {
              const schoolSnap = await db.collection("schools").doc(currentSchoolId).get();
              recordFirestoreReads("getMe:schoolFallback", 1);
              schoolName = (schoolSnap.data()?.["name"] as string | undefined) ?? null;
            }
          }
        } catch (err) {
          console.warn("getMe school lookup fallback:", err);
        }
      }

      return {
        id: userId,
        name:
          (profile?.["name"] as string | undefined) ||
          claimName ||
          (isSuperAdmin
            ? "Super Admin (saga7o)"
            : role === "ADMIN"
              ? "Administrator"
              : "Guru Pembimbing"),
        email: userEmail,
        phone: (profile?.["phone"] as string | null | undefined) ?? null,
        position: (profile?.["position"] as string | null | undefined) ?? null,
        schoolId: currentSchoolId ?? null,
        schoolName,
        status: (profile?.["status"] as string | undefined) ?? "ACTIVE",
        role,
        isSuperAdmin,
        isDemo: claims?.["isDemo"] === true,
      };
    });
  });

export const listPublicSchools = createServerFn({ method: "GET" }).handler(async () => {
  const { getRequestHeader } = await import("@tanstack/react-start/server");
  const clientIp = getClientIpFromHeaders(getRequestHeader);
  assertRateLimit(`public:schools:${clientIp}`, { maxRequests: 60, windowMs: 60_000 });

  try {
    const { getCachedSchools } = await (await import("./context.server")).getOps();
    const allSchools = await getCachedSchools();

    const activeSchools = allSchools
      .filter((s) => s.status === "ACTIVE")
      .sort((a, b) => (a.name || "").localeCompare(b.name || ""))
      .map((s) => ({
        id: s.id,
        name: s.name,
        school_code: s.school_code,
        city: s.city ?? null,
        province: s.province ?? null,
        status: s.status ?? "ACTIVE",
      }));

    if (activeSchools.length === 0) {
      return DUMMY_SCHOOLS.map((s) => ({
        id: s.id,
        name: s.name,
        school_code: s.school_code,
        city: s.city,
        province: s.province,
        status: s.status,
      }));
    }
    return activeSchools;
  } catch (err) {
    console.warn("listPublicSchools error, returning DUMMY_SCHOOLS fallback:", err);
    return DUMMY_SCHOOLS.map((s) => ({
      id: s.id,
      name: s.name,
      school_code: s.school_code,
      city: s.city,
      province: s.province,
      status: s.status,
    }));
  }
});

export const registerTeacherAccount = createServerFn({ method: "POST" })
  .validator((input: unknown) =>
    z
      .object({
        name: z.string().trim().min(2, "Nama minimal 2 karakter").max(120),
        email: z.string().trim().email("Format email tidak valid").max(160),
        password: z.string().min(6, "Password minimal 6 karakter").max(72),
        phone: z.string().trim().max(30).optional().default(""),
        position: z.string().trim().max(120).optional().default("Guru Pembimbing Magang"),
        schoolId: z.string().trim().max(100).optional().default(""),
      })
      .parse(input),
  )
  .handler(async ({ data }) => {
    const { getRequestHeader } = await import("@tanstack/react-start/server");
    const { verifyAppCheckIfEnforced } = await import("@/server/security/app-check.server");
    await verifyAppCheckIfEnforced(getRequestHeader);

    const clientIp = getClientIpFromHeaders(getRequestHeader);
    assertRateLimit(`auth:register:ip:${clientIp}`, {
      maxRequests: 5,
      windowMs: 15 * 60_000,
    });

    const email = data.email.toLowerCase().trim();
    assertRateLimit(`auth:register:email:${email}`, {
      maxRequests: 3,
      windowMs: 15 * 60_000,
    });

    const { db, adminAuth, getCachedSchools, upsertFirebaseUserWithProfile } = await (
      await import("./context.server")
    ).getOps();
    const { name, password, schoolId } = data;

    // Prevent registering over protected admin accounts from public signup
    if (isSuperAdminEmail(email)) {
      throw new Error("Akses Ditolak: Email ini tidak dapat didaftarkan melalui formulir guru.");
    }

    let targetSchoolId: string | null = null;
    try {
      const allSchools = await getCachedSchools();

      if (schoolId) {
        const direct = allSchools.find((s) => s.id === schoolId);
        if (direct) targetSchoolId = direct.id;
      }

      if (!targetSchoolId && schoolId) {
        const dummyMatch = DUMMY_SCHOOLS.find(
          (d) => d.id === schoolId || d.name.toLowerCase() === schoolId.toLowerCase(),
        );
        if (dummyMatch) {
          const existing = allSchools.find(
            (s) =>
              s.name.toLowerCase() === dummyMatch.name.toLowerCase() ||
              s.school_code.toLowerCase() === dummyMatch.school_code.toLowerCase(),
          );
          if (existing) {
            targetSchoolId = existing.id;
          } else {
            const newId = globalThis.crypto.randomUUID();
            const now = new Date().toISOString();
            await db.collection("schools").doc(newId).set({
              id: newId,
              name: dummyMatch.name,
              school_code: dummyMatch.school_code,
              city: dummyMatch.city,
              province: dummyMatch.province,
              address: dummyMatch.address,
              contact_phone: dummyMatch.phone,
              status: "ACTIVE",
              created_at: now,
              updated_at: now,
            });
            await (await import("./context.server")).invalidateServerCaches("schools:");
            targetSchoolId = newId;
          }
        }
      }

      if (!targetSchoolId && allSchools.length > 0) {
        const sorted = [...allSchools].sort((a, b) =>
          (a.created_at || "").localeCompare(b.created_at || ""),
        );
        targetSchoolId = sorted[0]?.id ?? null;
      }
    } catch (e) {
      console.warn("School resolution error in registerTeacherAccount:", e);
    }

    try {
      // Check if email already exists so public registration cannot overwrite an existing password
      let alreadyExists = false;
      try {
        await adminAuth.getUserByEmail(email);
        alreadyExists = true;
      } catch (lookupErr: unknown) {
        if (getErrCode(lookupErr) !== "auth/user-not-found") throw lookupErr;
      }
      if (alreadyExists) {
        throw new Error("Email ini sudah terdaftar. Silakan masuk atau gunakan Lupa Password.");
      }

      const res = await upsertFirebaseUserWithProfile(adminAuth, db, {
        name,
        email,
        password,
        role: "GURU",
        schoolId: targetSchoolId,
        phone: data.phone || null,
        position: data.position || "Guru Pembimbing Magang",
      });
      return { success: true, userId: res.uid };
    } catch (err: unknown) {
      const msg = getErrMsg(err);
      throw new Error(msg.startsWith("Email ini") ? msg : `Gagal mendaftarkan akun guru: ${msg}`);
    }
  });

export const updateTeacherProfileFn = createServerFn({ method: "POST" })
  .middleware([requireFirebaseAuth])
  .validator((input: unknown) =>
    z
      .object({
        name: z.string().trim().min(2).max(120),
        schoolId: z.string().min(1).max(100),
        position: z.string().trim().min(2).max(120),
        phone: z.string().trim().min(5).max(30),
        // Kept optional for client payload backwards compatibility; never trusted server-side.
        email: z.string().trim().email().max(160).optional(),
      })
      .parse(input),
  )
  .handler(async ({ data, context }) => {
    if (
      context.claims.email === "admin@example.com" ||
      context.claims.email === "guru@example.com"
    ) {
      throw new Error(
        "Akun Demo hanya memiliki akses lihat (View Only). Pengubahan data dinonaktifkan.",
      );
    }

    assertRateLimit(`profile:update:${context.userId}`, {
      maxRequests: 10,
      windowMs: 10 * 60_000,
    });

    const { db, adminAuth, recordFirestoreReads, getCachedSchools } = await (
      await import("./context.server")
    ).getOps();

    const existingSnap = await db.collection("profiles").doc(context.userId).get();
    recordFirestoreReads("updateTeacherProfileFn:profile", 1);
    const existing = existingSnap.exists ? (existingSnap.data() as Record<string, unknown>) : null;
    const isInitialOnboarding = !existing || !existing["phone"] || !existing["position"];

    const claimEmail = typeof context.claims?.["email"] === "string" ? context.claims["email"] : "";
    const claimRole =
      typeof context.claims?.["role"] === "string" ? context.claims["role"].toUpperCase() : "";
    const claimSchoolId =
      typeof context.claims?.["schoolId"] === "string" && context.claims["schoolId"].length > 0
        ? context.claims["schoolId"]
        : null;

    const email =
      claimEmail || (typeof existing?.["email"] === "string" && existing["email"]) || "";
    const isSuperAdmin = isSuperAdminEmail(claimEmail) || context.claims?.["isSuperAdmin"] === true;
    const storedRole = typeof existing?.["role"] === "string" ? existing["role"].toUpperCase() : "";
    const isAdmin =
      isSuperAdmin ||
      storedRole === "ADMIN" ||
      storedRole === "SUPER_ADMIN" ||
      claimRole === "ADMIN" ||
      claimRole === "SUPER_ADMIN";

    const now = new Date().toISOString();
    const resolvedRole =
      (typeof existing?.["role"] === "string" ? existing["role"] : null) ||
      (isSuperAdmin ? "SUPER_ADMIN" : isAdmin ? "ADMIN" : "GURU");

    const updatePayload: Record<string, unknown> = {
      id: context.userId,
      name: data.name,
      position: data.position,
      phone: data.phone,
      role: resolvedRole,
      status: (typeof existing?.["status"] === "string" ? existing["status"] : null) || "ACTIVE",
      ...(claimEmail && !existing?.["email"] ? { email: claimEmail } : {}),
      ...(!existing?.["created_at"] ? { created_at: now } : {}),
      updated_at: now,
    };
    void email;

    let resolvedSchoolId: string | null =
      (typeof existing?.["school_id"] === "string" ? existing["school_id"] : null) ??
      claimSchoolId ??
      null;

    if (data.schoolId && (isAdmin || isInitialOnboarding)) {
      const cachedSchools = await getCachedSchools();
      const cachedMatch = cachedSchools.find((s) => s.id === data.schoolId);
      if (!cachedMatch) {
        const schoolSnap = await db.collection("schools").doc(data.schoolId).get();
        recordFirestoreReads("updateTeacherProfileFn:schoolFallback", 1);
        if (!schoolSnap.exists) {
          throw new Error("Sekolah mitra yang dipilih tidak ditemukan.");
        }
      }
      updatePayload["school_id"] = data.schoolId;
      resolvedSchoolId = data.schoolId;
    }

    try {
      await db.collection("profiles").doc(context.userId).set(updatePayload, { merge: true });
      await adminAuth.setCustomUserClaims(context.userId, {
        role: resolvedRole,
        schoolId: resolvedSchoolId,
        isDemo: false,
        isSuperAdmin,
      });
      await (await import("./context.server")).invalidateServerCaches(`me:${context.userId}`);
    } catch (err: unknown) {
      throw new Error(getErrMsg(err, "Gagal memperbarui profil guru."));
    }
    return { success: true };
  });
