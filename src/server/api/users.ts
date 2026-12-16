import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { requireFirebaseAuth } from "@/integrations/firebase/auth-middleware";
import { DUMMY_USERS } from "@/lib/demo-data";
import {
  assertNotDemo,
  assertSuperAdminCaller,
  getErrCode,
  getErrMsg,
  isDemoEmail,
  isSuperAdminEmail,
} from "./shared";
import type { ProfileDoc } from "./types";

export const listUsers = createServerFn({ method: "GET" })
  .middleware([requireFirebaseAuth])
  .handler(async ({ context }) => {
    const { db, resolveCallerAccess, fetchAllDocs, getCachedSchools } = await (
      await import("./context.server")
    ).getOps();
    const caller = await resolveCallerAccess(db, context.userId, context.claims);
    assertSuperAdminCaller(caller);

    const [profilesData, schoolsData] = await Promise.all([
      fetchAllDocs<Omit<ProfileDoc, "id">>(db, "profiles"),
      getCachedSchools(),
    ]);

    if (profilesData.length === 0) {
      return DUMMY_USERS.map((u) => ({
        ...u,
        role: u.role as "SUPER_ADMIN" | "ADMIN" | "GURU",
        isSuperAdmin: u.role === "SUPER_ADMIN",
        schoolName: u.schools?.name ?? null,
      }));
    }

    profilesData.sort((a, b) => (b.created_at || "").localeCompare(a.created_at || ""));
    const schoolNameMap = new Map(schoolsData.map((s) => [s.id, s.name]));

    return profilesData.map((p) => {
      const email = p.email || "";
      const isSuper = isSuperAdminEmail(email);
      const userRole = (p.role || "GURU").toUpperCase();
      const resolvedRole: "SUPER_ADMIN" | "ADMIN" | "GURU" = isSuper
        ? "SUPER_ADMIN"
        : userRole === "ADMIN"
          ? "ADMIN"
          : "GURU";
      return {
        ...p,
        role: resolvedRole,
        isSuperAdmin: isSuper,
        schoolName: p.school_id ? (schoolNameMap.get(p.school_id) ?? null) : null,
      };
    });
  });

export const createGuruUser = createServerFn({ method: "POST" })
  .middleware([requireFirebaseAuth])
  .validator((input: unknown) =>
    z
      .object({
        name: z.string().trim().min(2, "Nama minimal 2 karakter").max(120),
        email: z.string().trim().email("Format email tidak valid").max(160),
        password: z.string().min(6, "Password minimal 6 karakter").max(72),
        school_id: z
          .union([z.string().min(1), z.string().length(0), z.null(), z.undefined()])
          .transform((val) => (!val || val === "" ? null : val)),
        role: z.enum(["ADMIN", "GURU"]).default("GURU"),
        user_id: z.string().min(1).optional().nullable(),
      })
      .parse(input),
  )
  .handler(async ({ data, context }) => {
    assertNotDemo(context);
    const { db, adminAuth, resolveCallerAccess, upsertFirebaseUserWithProfile, writeAuditLog } =
      await (await import("./context.server")).getOps();
    const caller = await resolveCallerAccess(db, context.userId, context.claims);
    assertSuperAdminCaller(caller);

    const cleanEmail = data.email.toLowerCase().trim();
    let assignedSchoolId: string | null = data.role === "ADMIN" ? null : data.school_id || null;
    if (data.role === "GURU" && !assignedSchoolId) {
      const firstSchoolSnap = await db
        .collection("schools")
        .where("status", "==", "ACTIVE")
        .limit(1)
        .get();
      assignedSchoolId = firstSchoolSnap.docs[0]?.id ?? null;
    }

    try {
      const created = await upsertFirebaseUserWithProfile(adminAuth, db, {
        name: data.name,
        email: cleanEmail,
        password: data.password,
        role: data.role,
        schoolId: assignedSchoolId,
      });

      await writeAuditLog(db, {
        user_id: context.userId,
        action: "CREATE",
        entity: "user",
        entity_id: created.uid,
        detail: `${cleanEmail} (${data.role})`,
      });

      return { ok: true, userId: created.uid, email: cleanEmail, role: data.role };
    } catch (err: unknown) {
      throw new Error(`Gagal membuat akun pengguna: ${getErrMsg(err)}`);
    }
  });

export const updateUser = createServerFn({ method: "POST" })
  .middleware([requireFirebaseAuth])
  .validator((input: unknown) =>
    z
      .object({
        id: z.string().min(1),
        name: z.string().trim().min(2, "Nama minimal 2 karakter").max(120),
        school_id: z
          .union([z.string().min(1), z.string().length(0), z.null(), z.undefined()])
          .transform((val) => (!val || val === "" ? null : val)),
        status: z.enum(["ACTIVE", "INACTIVE"]),
        role: z.enum(["ADMIN", "GURU"]),
      })
      .parse(input),
  )
  .handler(async ({ data, context }) => {
    assertNotDemo(context);
    const { db, adminAuth, resolveCallerAccess, writeAuditLog } = await (
      await import("./context.server")
    ).getOps();
    const caller = await resolveCallerAccess(db, context.userId, context.claims);
    assertSuperAdminCaller(caller);

    const profRef = db.collection("profiles").doc(data.id);
    const profSnap = await profRef.get();
    if (!profSnap.exists) {
      throw new Error("Data pengguna gagal disimpan.");
    }

    const email = String(profSnap.data()?.["email"] || "");
    const superAdmin = isSuperAdminEmail(email);
    const nextRole = superAdmin ? "SUPER_ADMIN" : data.role;
    const nextSchoolId = data.role === "ADMIN" ? null : data.school_id;

    try {
      await profRef.update({
        name: data.name,
        school_id: nextSchoolId,
        status: data.status,
        role: nextRole,
        updated_at: new Date().toISOString(),
      });

      try {
        await adminAuth.updateUser(data.id, {
          displayName: data.name,
          disabled: data.status === "INACTIVE",
        });
        await adminAuth.setCustomUserClaims(data.id, {
          role: nextRole,
          schoolId: nextSchoolId,
          isDemo: isDemoEmail(email),
          isSuperAdmin: superAdmin,
        });
      } catch (authErr) {
        console.warn("updateUser Auth sync warning:", authErr);
      }
    } catch {
      throw new Error("Data pengguna gagal disimpan.");
    }

    await writeAuditLog(db, {
      user_id: context.userId,
      action: "UPDATE",
      entity: "user",
      entity_id: data.id,
      detail: `${data.status} - ${data.role}`,
    });
    await (await import("./context.server")).invalidateServerCaches(`me:${data.id}`);

    return { ok: true };
  });

export const deleteUser = createServerFn({ method: "POST" })
  .middleware([requireFirebaseAuth])
  .validator((input: unknown) => z.object({ id: z.string().min(1) }).parse(input))
  .handler(async ({ data, context }) => {
    assertNotDemo(context);
    const { db, adminAuth, resolveCallerAccess, commitInBatches, writeAuditLog } = await (
      await import("./context.server")
    ).getOps();
    const caller = await resolveCallerAccess(db, context.userId, context.claims);
    assertSuperAdminCaller(caller);

    const { id } = data;
    if (id === context.userId) {
      throw new Error("Anda tidak dapat menghapus akun Anda sendiri.");
    }

    try {
      const [subInterns, appInterns, reports, logs] = await Promise.all([
        db.collection("internships").where("submitted_by", "==", id).get(),
        db.collection("internships").where("approved_by", "==", id).get(),
        db.collection("internship_reports").where("created_by", "==", id).get(),
        db.collection("audit_logs").where("user_id", "==", id).get(),
      ]);

      const ops: Array<(batch: FirebaseFirestore.WriteBatch) => void> = [];
      for (const doc of subInterns.docs) {
        ops.push((b) => b.update(db.collection("internships").doc(doc.id), { submitted_by: null }));
      }
      for (const doc of appInterns.docs) {
        ops.push((b) => b.update(db.collection("internships").doc(doc.id), { approved_by: null }));
      }
      for (const doc of reports.docs) {
        ops.push((b) =>
          b.update(db.collection("internship_reports").doc(doc.id), { created_by: null }),
        );
      }
      for (const doc of logs.docs) {
        ops.push((b) => b.update(db.collection("audit_logs").doc(doc.id), { user_id: null }));
      }
      ops.push((b) => b.delete(db.collection("profiles").doc(id)));

      await commitInBatches(db, ops);
    } catch {
      await db
        .collection("profiles")
        .doc(id)
        .set(
          { status: "INACTIVE", school_id: null, updated_at: new Date().toISOString() },
          { merge: true },
        );
    }

    try {
      await adminAuth.deleteUser(id);
    } catch {
      // ignore if user already removed from Auth
    }

    await writeAuditLog(db, {
      user_id: context.userId,
      action: "DELETE",
      entity: "user",
      entity_id: id,
      detail: "Hapus akun pengguna",
    });
    await (await import("./context.server")).invalidateServerCaches(`me:${id}`);

    return { ok: true };
  });
