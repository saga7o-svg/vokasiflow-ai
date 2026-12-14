import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { requireFirebaseAuth } from "@/integrations/firebase/auth-middleware";
import { forecastSeries, type DemandPoint, type ForecastResult } from "@/lib/analytics";
import {
  analyzeCurriculumWithGemini,
  recommendNearestSchoolsWithGemini,
  matchSpecialSkillsStudentsWithGemini,
} from "@/lib/gemini";
import {
  DUMMY_SCHOOLS,
  DUMMY_COMPANIES,
  DUMMY_STUDENTS,
  DUMMY_INTERNSHIPS,
  DUMMY_DASHBOARD_STATS,
  DUMMY_USERS,
} from "./demo-data";
import { extractMetadata, embedMetadata, stripMetadata, mergeMetadata } from "./meta-serializer";

interface SchoolDoc {
  id: string;
  name: string;
  school_code: string;
  address: string | null;
  city: string | null;
  province: string | null;
  contact_name?: string | null;
  contact_phone?: string | null;
  mentor?: string | null;
  partnership_type?: string | null;
  status: string;
  created_at?: string;
  updated_at?: string;
}

interface StudentDoc {
  id: string;
  school_id: string;
  student_number: string;
  name: string;
  gender: string | null;
  birth_date: string | null;
  phone: string | null;
  email: string | null;
  competency: string;
  status: string;
  created_at?: string;
  updated_at?: string;
  batch_id?: string | null;
  mentor?: string | null;
  city?: string | null;
  program_status?: string | null;
  talent_pool_year?: string | null;
  driving_r4?: string | null;
  sim_a?: string | null;
  sim_c?: string | null;
  theory_score?: string | null;
  interview_score?: string | null;
  graduation_status?: string | null;
}

interface CompanyBranchDoc {
  id: string;
  branch_name: string;
  address: string;
  city?: string | null;
  province?: string | null;
  contact_person?: string | null;
  phone?: string | null;
  internCount?: number;
}

interface CompanyDoc {
  id: string;
  name: string;
  company_code: string;
  industry: string | null;
  address: string | null;
  city: string | null;
  province: string | null;
  contact_name: string | null;
  contact_email: string | null;
  contact_phone: string | null;
  status: string;
  created_at?: string;
  updated_at?: string;
}

interface CompanyQuotaDoc {
  id: string;
  company_id: string;
  competency: string;
  period: string;
  quota: number;
  used_quota: number;
  created_at?: string;
  updated_at?: string;
}

interface ProfileDoc {
  id: string;
  name: string;
  email: string;
  school_id: string | null;
  role?: string;
  phone?: string | null;
  position?: string | null;
  status: string;
  created_at?: string;
  updated_at?: string;
}

interface InternshipReportDoc {
  id: string;
  internship_id: string;
  school_id?: string | null;
  report_date: string;
  activity: string;
  achievement: string | null;
  obstacles: string | null;
  notes: string | null;
  created_by: string | null;
  created_at?: string;
  updated_at?: string;
}

interface AttendanceDoc {
  id: string;
  internship_id: string;
  school_id?: string | null;
  date: string;
  status: string;
  check_in?: string | null;
  check_out?: string | null;
  notes: string | null;
  created_at?: string;
}

interface EvaluationDoc {
  id: string;
  internship_id: string;
  school_id?: string | null;
  technical_score: number;
  non_technical_score: number;
  discipline_score: number;
  attendance_score: number;
  final_score: number;
  evaluator_name: string | null;
  notes: string | null;
  created_at?: string;
  updated_at?: string;
}

function getErrMsg(err: unknown, fallback = "Silakan coba lagi."): string {
  if (err instanceof Error && err.message) return err.message;
  if (
    typeof err === "object" &&
    err !== null &&
    "message" in err &&
    typeof err.message === "string" &&
    err.message
  ) {
    return err.message;
  }
  return fallback;
}

function getErrCode(err: unknown): string | undefined {
  if (typeof err === "object" && err !== null && "code" in err && typeof err.code === "string") {
    return err.code;
  }
  return undefined;
}

export function isDemoEmail(email?: string | null): boolean {
  if (!email) return false;
  const lower = email.toLowerCase().trim();
  return lower === "admin@example.com" || lower === "guru@example.com";
}

function assertNotDemo(context: { claims?: { email?: string } }) {
  if (isDemoEmail(context.claims?.email)) {
    throw new Error(
      "Akses Ditolak: Akun Demo hanya memiliki akses lihat (View Only). Pengubahan data dinonaktifkan demi keamanan.",
    );
  }
}

export function isSuperAdminEmail(email?: string | null): boolean {
  if (!email) return false;
  const lower = email.toLowerCase().trim();
  return (
    lower === "saga7o@example.com" ||
    lower.startsWith("saga7o@") ||
    lower === "saga7o" ||
    lower === "admin@example.com" ||
    lower === "admin@vokasiflow.ai"
  );
}

function assertAdminCaller(caller: { isAdmin: boolean }): void {
  if (!caller.isAdmin) {
    throw new Error("Akses Ditolak: Tindakan ini memerlukan hak akses Administrator.");
  }
}

function assertSuperAdminCaller(caller: { isSuperAdmin: boolean; isAdmin: boolean }): void {
  if (!caller.isSuperAdmin && !caller.isAdmin) {
    throw new Error("Akses Ditolak: Fitur Manajemen User hanya dapat diakses oleh Administrator.");
  }
}

async function getOps() {
  const [{ getAdminDb, getAdminAuth }, ops, helpers] = await Promise.all([
    import("@/integrations/firebase/admin.server"),
    import("@/integrations/firebase/firestore-ops.server"),
    import("@/integrations/firebase/firestore-helpers"),
  ]);
  return {
    db: getAdminDb(),
    adminAuth: getAdminAuth(),
    ...ops,
    ...helpers,
  };
}

export const getMe = createServerFn({ method: "GET" })
  .middleware([requireFirebaseAuth])
  .handler(async ({ context }) => {
    const { db, resolveCallerAccess } = await getOps();
    const { userId, claims } = context;
    const caller = await resolveCallerAccess(db, userId, claims);

    const profSnap = await db.collection("profiles").doc(userId).get();
    const profile = profSnap.exists ? (profSnap.data() as Record<string, unknown>) : null;

    const userEmail = (profile?.["email"] as string | undefined) ?? caller.email ?? "";
    const isSuperAdmin = isSuperAdminEmail(userEmail);
    const isDemoAdmin = userEmail.toLowerCase() === "admin@example.com";
    const isDemoGuru = userEmail.toLowerCase() === "guru@example.com";
    const isDemo = isDemoAdmin || isDemoGuru;

    const role: "SUPER_ADMIN" | "ADMIN" | "GURU" = isSuperAdmin
      ? "SUPER_ADMIN"
      : caller.isAdmin || isDemoAdmin
        ? "ADMIN"
        : "GURU";

    let currentSchoolId = (profile?.["school_id"] as string | null | undefined) ?? caller.schoolId;

    if (!currentSchoolId && (role === "GURU" || isDemoGuru)) {
      const firstSchoolSnap = await db
        .collection("schools")
        .orderBy("created_at", "asc")
        .limit(1)
        .get();
      const firstDoc = firstSchoolSnap.docs[0];
      if (firstDoc) {
        currentSchoolId = firstDoc.id;
        const now = new Date().toISOString();
        const initialFields: Record<string, unknown> = {
          id: userId,
          email: userEmail,
          school_id: currentSchoolId,
          updated_at: now,
        };
        if (!profSnap.exists) {
          initialFields["role"] = role;
          initialFields["status"] = "ACTIVE";
          initialFields["name"] = typeof claims["name"] === "string" ? claims["name"] : "";
          initialFields["created_at"] = now;
        }
        await db.collection("profiles").doc(userId).set(initialFields, { merge: true });
      }
    }

    let schoolName: string | null = null;
    if (currentSchoolId) {
      const schoolSnap = await db.collection("schools").doc(currentSchoolId).get();
      schoolName = (schoolSnap.data()?.["name"] as string | undefined) ?? null;
    }

    return {
      id: userId,
      name:
        (profile?.["name"] as string | undefined) ||
        (isSuperAdmin
          ? "Super Admin (saga7o)"
          : isDemoAdmin
            ? "Admin Pusat"
            : isDemoGuru
              ? "Guru Pembimbing"
              : ""),
      email: userEmail,
      phone: (profile?.["phone"] as string | null | undefined) ?? null,
      position: (profile?.["position"] as string | null | undefined) ?? null,
      schoolId: currentSchoolId ?? null,
      schoolName,
      status: (profile?.["status"] as string | undefined) ?? "ACTIVE",
      role,
      isSuperAdmin,
      isDemo,
    };
  });

export const getDashboard = createServerFn({ method: "GET" })
  .middleware([requireFirebaseAuth])
  .handler(async ({ context }) => {
    if (isDemoEmail(context.claims?.email)) {
      return DUMMY_DASHBOARD_STATS;
    }
    try {
      const { db, fetchAllDocs, resolveCallerAccess } = await getOps();
      const caller = await resolveCallerAccess(db, context.userId, context.claims);

      const [schools, allStudents, companies, allInternships, allEvaluations] = await Promise.all([
        fetchAllDocs<{ status?: string }>(db, "schools"),
        fetchAllDocs<{ status?: string; school_id?: string | null }>(db, "students"),
        fetchAllDocs<{ status?: string }>(db, "companies"),
        fetchAllDocs<{
          status?: string;
          student_id?: string;
          start_date?: string | null;
          period?: string;
          competency?: string;
          school_id?: string | null;
        }>(db, "internships"),
        fetchAllDocs<{ final_score?: number; internship_id?: string; school_id?: string | null }>(
          db,
          "evaluations",
        ),
      ]);

      const students = caller.isAdmin
        ? allStudents
        : allStudents.filter((s) => s.school_id === caller.schoolId);
      const internships = caller.isAdmin
        ? allInternships
        : allInternships.filter((i) => i.school_id === caller.schoolId);
      const scopedInternshipIds = new Set(internships.map((i) => i.id));
      const evaluations = caller.isAdmin
        ? allEvaluations
        : allEvaluations.filter((e) => e.internship_id && scopedInternshipIds.has(e.internship_id));

      const byStatus = (status: string) => internships.filter((i) => i.status === status).length;
      const finished = internships.filter((i) =>
        ["COMPLETED", "CANCELLED"].includes(i.status || ""),
      ).length;
      const completed = byStatus("COMPLETED");
      const scores = evaluations.map((e) => Number(e.final_score)).filter((n) => !isNaN(n));
      const placedStudents = new Set(
        internships
          .filter((i) => ["SUBMITTED", "APPROVED", "ACTIVE", "COMPLETED"].includes(i.status || ""))
          .map((i) => i.student_id),
      );

      const trendMap = new Map<string, number>();
      for (const i of internships) {
        const month = (i.start_date ?? "").slice(0, 7);
        if (month) trendMap.set(month, (trendMap.get(month) ?? 0) + 1);
      }
      const competencyMap = new Map<string, number>();
      for (const i of internships) {
        const comp = i.competency || "CPC";
        competencyMap.set(comp, (competencyMap.get(comp) ?? 0) + 1);
      }

      return {
        totalSchools: schools.filter((s) => s.status === "ACTIVE").length,
        totalStudents: students.filter((s) => s.status === "ACTIVE").length,
        totalCompanies: companies.filter((c) => c.status === "ACTIVE").length,
        activeInternships: byStatus("ACTIVE"),
        pendingApprovals: byStatus("SUBMITTED"),
        completedInternships: completed,
        rejected: byStatus("REJECTED"),
        approved: byStatus("APPROVED"),
        draft: byStatus("DRAFT"),
        submitted: byStatus("SUBMITTED"),
        successRate: finished === 0 ? 0 : Math.round((completed / finished) * 1000) / 10,
        unplacedStudents: students.filter((s) => s.status === "ACTIVE" && !placedStudents.has(s.id))
          .length,
        averageScore:
          scores.length === 0
            ? 0
            : Math.round((scores.reduce((a, b) => a + b, 0) / scores.length) * 10) / 10,
        statusChart: [
          { name: "Draft", value: byStatus("DRAFT") },
          { name: "Diajukan", value: byStatus("SUBMITTED") },
          { name: "Disetujui", value: byStatus("APPROVED") },
          { name: "Berjalan", value: byStatus("ACTIVE") },
          { name: "Selesai", value: completed },
          { name: "Ditolak", value: byStatus("REJECTED") },
        ],
        trendChart: [...trendMap.entries()]
          .sort((a, b) => a[0].localeCompare(b[0]))
          .map(([month, value]) => ({ name: month, value })),
        competencyChart: [...competencyMap.entries()]
          .sort((a, b) => b[1] - a[1])
          .map(([name, value]) => ({ name, value })),
      };
    } catch (err) {
      console.warn("getDashboard error, returning fallback stats:", err);
      return DUMMY_DASHBOARD_STATS;
    }
  });

export const listPublicSchools = createServerFn({ method: "GET" }).handler(async () => {
  try {
    const { db, fetchAllDocs } = await getOps();
    const allSchools = await fetchAllDocs<{
      name: string;
      school_code: string;
      city?: string | null;
      province?: string | null;
      status?: string;
    }>(db, "schools");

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
        name: z.string().trim().min(2, "Nama minimal 2 karakter"),
        email: z.string().trim().email("Format email tidak valid"),
        password: z.string().min(6, "Password minimal 6 karakter"),
        phone: z.string().trim().optional().default(""),
        position: z.string().trim().optional().default("Guru Pembimbing Magang"),
        schoolId: z.string().trim().optional().default(""),
      })
      .parse(input),
  )
  .handler(async ({ data }) => {
    const { db, adminAuth, fetchAllDocs, upsertFirebaseUserWithProfile } = await getOps();
    const email = data.email.toLowerCase().trim();
    const { name, password, schoolId } = data;

    // Prevent registering over protected admin accounts from public signup
    if (isSuperAdminEmail(email)) {
      throw new Error("Akses Ditolak: Email ini tidak dapat didaftarkan melalui formulir guru.");
    }

    let targetSchoolId: string | null = null;
    try {
      const allSchools = await fetchAllDocs<{
        name: string;
        school_code: string;
        created_at?: string;
      }>(db, "schools");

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

export const listSchools = createServerFn({ method: "GET" })
  .middleware([requireFirebaseAuth])
  .handler(async ({ context }) => {
    if (isDemoEmail(context.claims?.email)) {
      return DUMMY_SCHOOLS;
    }
    try {
      const { db, fetchAllDocs } = await getOps();
      const rows = await fetchAllDocs<Omit<SchoolDoc, "id">>(db, "schools");
      if (rows.length === 0) {
        return DUMMY_SCHOOLS;
      }

      rows.sort((a, b) => (a.name || "").localeCompare(b.name || ""));

      return rows.map((s) => {
        const { cleanText: cleanAddress, metadata: meta } = extractMetadata<{
          mentor?: string | null;
          partnership_type?: string | null;
        }>(s.address);

        const mentor = s.mentor ?? meta?.mentor ?? null;
        const partnership_type = s.partnership_type ?? meta?.partnership_type ?? null;

        return {
          ...s,
          address: cleanAddress || null,
          mentor,
          partnership_type,
        };
      });
    } catch (err) {
      console.warn("listSchools query error, falling back to DUMMY_SCHOOLS:", err);
      return DUMMY_SCHOOLS;
    }
  });

export const saveSchool = createServerFn({ method: "POST" })
  .middleware([requireFirebaseAuth])
  .validator((input: unknown) =>
    z
      .object({
        id: z.string().min(1).optional(),
        name: z.string().trim().min(2).max(150),
        school_code: z.string().trim().min(1).max(50),
        address: z.string().trim().max(300).nullable().default(null),
        city: z.string().trim().max(100).nullable().default(null),
        province: z.string().trim().max(100).nullable().default(null),
        mentor: z.string().trim().max(100).nullable().default(null),
        partnership_type: z.string().trim().max(100).nullable().default(null),
        contact_name: z.string().trim().max(100).nullable().default(null),
        contact_phone: z.string().trim().max(50).nullable().default(null),
        status: z.enum(["ACTIVE", "INACTIVE"]).default("ACTIVE"),
      })
      .parse(input),
  )
  .handler(async ({ data, context }) => {
    assertNotDemo(context);
    const { db, resolveCallerAccess, writeAuditLog } = await getOps();
    const caller = await resolveCallerAccess(db, context.userId, context.claims);
    assertAdminCaller(caller);

    const { id, ...values } = data;
    const dupSnap = await db
      .collection("schools")
      .where("school_code", "==", values.school_code)
      .get();
    const conflict = dupSnap.docs.find((d) => d.id !== id);
    if (conflict) {
      throw new Error("Data sekolah gagal disimpan: Pastikan kode sekolah unik.");
    }

    const now = new Date().toISOString();
    const docId = id || globalThis.crypto.randomUUID();
    const cleanAddress = stripMetadata(values.address) || null;
    const embeddedAddress =
      values.mentor || values.partnership_type
        ? embedMetadata(cleanAddress, {
            mentor: values.mentor || null,
            partnership_type: values.partnership_type || null,
          })
        : cleanAddress;

    if (id) {
      await db
        .collection("schools")
        .doc(id)
        .set(
          {
            ...values,
            id,
            address: embeddedAddress,
            updated_at: now,
          },
          { merge: true },
        );
    } else {
      await db
        .collection("schools")
        .doc(docId)
        .set({
          ...values,
          id: docId,
          address: embeddedAddress,
          created_at: now,
          updated_at: now,
        });
    }

    await writeAuditLog(db, {
      user_id: context.userId,
      action: id ? "UPDATE" : "CREATE",
      entity: "school",
      entity_id: docId,
      detail: values.name,
    });

    return { ok: true };
  });

export const importSchoolsBulk = createServerFn({ method: "POST" })
  .middleware([requireFirebaseAuth])
  .validator((input: unknown) =>
    z
      .object({
        schools: z
          .array(
            z.object({
              name: z.string().trim().min(1),
              school_code: z.string().trim().min(1),
              address: z.string().trim().nullable().optional().default(null),
              city: z.string().trim().nullable().optional().default(null),
              province: z.string().trim().nullable().optional().default(null),
              mentor: z.string().trim().nullable().optional().default(null),
              partnership_type: z.string().trim().nullable().optional().default(null),
              contact_name: z.string().trim().nullable().optional().default(null),
              contact_phone: z.string().trim().nullable().optional().default(null),
              status: z.enum(["ACTIVE", "INACTIVE"]).default("ACTIVE"),
            }),
          )
          .min(1, "Minimal 1 data sekolah untuk diimpor.")
          .max(1000, "Maksimal 1000 baris dalam satu kali impor."),
        upsert: z.boolean().default(true),
      })
      .parse(input),
  )
  .handler(async ({ data, context }) => {
    assertNotDemo(context);
    const { db, resolveCallerAccess, fetchAllDocs, commitInBatches, writeAuditLog } =
      await getOps();
    const caller = await resolveCallerAccess(db, context.userId, context.claims);
    assertAdminCaller(caller);

    const { schools, upsert } = data;
    const existingSchools = await fetchAllDocs<{ school_code?: string; created_at?: string }>(
      db,
      "schools",
    );
    const existingByCode = new Map<string, { id: string; created_at?: string }>();
    for (const s of existingSchools) {
      if (s.school_code) {
        existingByCode.set(s.school_code.toUpperCase().trim(), {
          id: s.id,
          ...(s.created_at ? { created_at: s.created_at } : {}),
        });
      }
    }

    const now = new Date().toISOString();
    const ops: Array<(batch: FirebaseFirestore.WriteBatch) => void> = [];
    const seenCodesInBatch = new Set<string>();

    for (let i = 0; i < schools.length; i++) {
      const item = schools[i]!;
      const code = item.school_code.toUpperCase().trim();
      const existing = existingByCode.get(code);

      if (!upsert && (existing || seenCodesInBatch.has(code))) {
        throw new Error(
          `Gagal menyimpan ke database (Batch ${Math.floor(i / 50) + 1}): Kode sekolah ${code} duplikat.`,
        );
      }

      const docId = existing?.id || globalThis.crypto.randomUUID();
      if (!existing) {
        existingByCode.set(code, { id: docId, created_at: now });
      }
      seenCodesInBatch.add(code);

      const payload = {
        id: docId,
        name: item.name,
        school_code: code,
        address: item.address || null,
        city: item.city || null,
        province: item.province || null,
        mentor: item.mentor || null,
        partnership_type: item.partnership_type || null,
        contact_name: item.contact_name || null,
        contact_phone: item.contact_phone || null,
        status: item.status,
        created_at: existing?.created_at ?? now,
        updated_at: now,
      };

      ops.push((b) => b.set(db.collection("schools").doc(docId), payload, { merge: true }));
    }

    await commitInBatches(db, ops);
    const processedCount = schools.length;

    await writeAuditLog(db, {
      user_id: context.userId,
      action: "IMPORT_EXCEL",
      entity: "school",
      entity_id: null,
      detail: `Import bulk ${processedCount} data sekolah via Excel`,
    });

    return { success: true, count: processedCount };
  });

export const deleteSchool = createServerFn({ method: "POST" })
  .middleware([requireFirebaseAuth])
  .validator((input: unknown) => z.object({ id: z.string().min(1) }).parse(input))
  .handler(async ({ data, context }) => {
    assertNotDemo(context);
    const {
      db,
      resolveCallerAccess,
      queryInChunks,
      cascadeDeleteInternships,
      commitInBatches,
      writeAuditLog,
    } = await getOps();
    const caller = await resolveCallerAccess(db, context.userId, context.claims);
    assertAdminCaller(caller);

    const { id } = data;

    try {
      const [linkedProfiles, studentRows, directInterns] = await Promise.all([
        db.collection("profiles").where("school_id", "==", id).get(),
        db.collection("students").where("school_id", "==", id).get(),
        db.collection("internships").where("school_id", "==", id).get(),
      ]);

      const studentIds = studentRows.docs.map((d) => d.id);
      const studentInterns =
        studentIds.length > 0
          ? await queryInChunks(db, "internships", "student_id", studentIds)
          : [];

      const allInternIds = Array.from(
        new Set([...studentInterns.map((i) => i.id), ...directInterns.docs.map((d) => d.id)]),
      );
      await cascadeDeleteInternships(db, allInternIds);

      const ops: Array<(batch: FirebaseFirestore.WriteBatch) => void> = [];
      for (const p of linkedProfiles.docs) {
        ops.push((b) =>
          b.update(db.collection("profiles").doc(p.id), {
            school_id: null,
            updated_at: new Date().toISOString(),
          }),
        );
      }
      for (const sId of studentIds) {
        ops.push((b) => b.delete(db.collection("students").doc(sId)));
      }
      ops.push((b) => b.delete(db.collection("schools").doc(id)));

      await commitInBatches(db, ops);
    } catch (err: unknown) {
      throw new Error(`Gagal menghapus data sekolah: ${getErrMsg(err)}`);
    }

    await writeAuditLog(db, {
      user_id: context.userId,
      action: "DELETE",
      entity: "school",
      entity_id: id,
      detail: "Menghapus data sekolah",
    });

    return { ok: true };
  });

export const bulkDeleteSchools = createServerFn({ method: "POST" })
  .middleware([requireFirebaseAuth])
  .validator((input: unknown) =>
    z.object({ ids: z.array(z.string().min(1)).min(1, "Pilih minimal 1 sekolah") }).parse(input),
  )
  .handler(async ({ data, context }) => {
    assertNotDemo(context);
    const {
      db,
      resolveCallerAccess,
      queryInChunks,
      cascadeDeleteInternships,
      commitInBatches,
      writeAuditLog,
    } = await getOps();
    const caller = await resolveCallerAccess(db, context.userId, context.claims);
    assertAdminCaller(caller);

    const { ids } = data;
    try {
      const [linkedProfiles, studentRows, directInterns] = await Promise.all([
        queryInChunks(db, "profiles", "school_id", ids),
        queryInChunks(db, "students", "school_id", ids),
        queryInChunks(db, "internships", "school_id", ids),
      ]);

      const studentIds = studentRows.map((s) => s.id);
      const studentInterns =
        studentIds.length > 0
          ? await queryInChunks(db, "internships", "student_id", studentIds)
          : [];

      const allInternIds = Array.from(
        new Set([...studentInterns.map((i) => i.id), ...directInterns.map((i) => i.id)]),
      );
      await cascadeDeleteInternships(db, allInternIds);

      const ops: Array<(batch: FirebaseFirestore.WriteBatch) => void> = [];
      for (const p of linkedProfiles) {
        ops.push((b) =>
          b.update(db.collection("profiles").doc(p.id), {
            school_id: null,
            updated_at: new Date().toISOString(),
          }),
        );
      }
      for (const sId of studentIds) {
        ops.push((b) => b.delete(db.collection("students").doc(sId)));
      }
      for (const id of ids) {
        ops.push((b) => b.delete(db.collection("schools").doc(id)));
      }

      await commitInBatches(db, ops);
    } catch (err: unknown) {
      throw new Error(`Gagal menghapus sekolah terpilih: ${getErrMsg(err)}`);
    }

    await writeAuditLog(db, {
      user_id: context.userId,
      action: "BULK_DELETE",
      entity: "school",
      entity_id: null,
      detail: `Hapus massal ${ids.length} sekolah`,
    });

    return { success: true, count: ids.length };
  });

export const bulkUpdateSchoolsStatus = createServerFn({ method: "POST" })
  .middleware([requireFirebaseAuth])
  .validator((input: unknown) =>
    z
      .object({
        ids: z.array(z.string().min(1)).min(1, "Pilih minimal 1 sekolah"),
        status: z.enum(["ACTIVE", "INACTIVE"]),
      })
      .parse(input),
  )
  .handler(async ({ data, context }) => {
    assertNotDemo(context);
    const { db, resolveCallerAccess, commitInBatches, writeAuditLog } = await getOps();
    const caller = await resolveCallerAccess(db, context.userId, context.claims);
    assertAdminCaller(caller);

    const { ids, status } = data;
    const now = new Date().toISOString();
    try {
      await commitInBatches(
        db,
        ids.map(
          (id) => (b) => b.update(db.collection("schools").doc(id), { status, updated_at: now }),
        ),
      );
    } catch (err: unknown) {
      throw new Error(`Gagal mengubah status sekolah terpilih: ${getErrMsg(err)}`);
    }

    await writeAuditLog(db, {
      user_id: context.userId,
      action: "BULK_UPDATE_STATUS",
      entity: "school",
      entity_id: null,
      detail: `Ubah status ${ids.length} sekolah menjadi ${status}`,
    });

    return { success: true, count: ids.length };
  });

export const listStudents = createServerFn({ method: "GET" })
  .middleware([requireFirebaseAuth])
  .handler(async ({ context }) => {
    if (isDemoEmail(context.claims?.email)) {
      return DUMMY_STUDENTS;
    }

    const { db, resolveCallerAccess, fetchAllDocs, fetchDocsByIds } = await getOps();
    const caller = await resolveCallerAccess(db, context.userId, context.claims);

    let studentRows: StudentDoc[];
    if (caller.isAdmin) {
      studentRows = await fetchAllDocs<Omit<StudentDoc, "id">>(db, "students");
    } else if (caller.schoolId) {
      const snap = await db.collection("students").where("school_id", "==", caller.schoolId).get();
      studentRows = snap.docs.map((d) => ({ ...(d.data() as Omit<StudentDoc, "id">), id: d.id }));
    } else {
      studentRows = [];
    }

    studentRows.sort((a, b) => (a.name || "").localeCompare(b.name || ""));

    const schoolIds = studentRows.map((s) => s.school_id).filter((id): id is string => Boolean(id));
    const schoolMap = await fetchDocsByIds<{
      name?: string;
      school_code?: string;
      city?: string | null;
      province?: string | null;
    }>(db, "schools", schoolIds);

    interface StudentMeta {
      batch_id?: string | null;
      mentor?: string | null;
      city?: string | null;
      program_status?: string | null;
      talent_pool_year?: string | null;
      driving_r4?: string | null;
      sim_a?: string | null;
      sim_c?: string | null;
      theory_score?: string | null;
      interview_score?: string | null;
      graduation_status?: string | null;
    }

    return studentRows.map((s) => {
      const schoolObj = s.school_id ? (schoolMap.get(s.school_id) ?? null) : null;
      const schoolsJoin = schoolObj
        ? {
            name: schoolObj.name || "-",
            school_code: schoolObj.school_code || "",
            city: schoolObj.city ?? null,
            province: schoolObj.province ?? null,
          }
        : null;

      const sourceStr = `${s.email || ""} ${s.phone || ""} ${s.competency || ""}`;
      const { metadata: meta } = extractMetadata<StudentMeta>(sourceStr);

      const batch_id = s.batch_id ?? meta?.batch_id ?? "Batch 01";
      const mentor = s.mentor ?? meta?.mentor ?? null;
      const city = s.city ?? meta?.city ?? null;
      const program_status = s.program_status ?? meta?.program_status ?? "TalentPool";
      const talent_pool_year = s.talent_pool_year ?? meta?.talent_pool_year ?? "2024";
      const driving_r4 = s.driving_r4 ?? meta?.driving_r4 ?? null;
      const sim_a = s.sim_a ?? meta?.sim_a ?? null;
      const sim_c = s.sim_c ?? meta?.sim_c ?? null;
      const theory_score = s.theory_score ?? meta?.theory_score ?? null;
      const interview_score = s.interview_score ?? meta?.interview_score ?? null;
      const graduation_status =
        s.graduation_status ??
        meta?.graduation_status ??
        (s.status === "ACTIVE" ? "Lulus" : "Tidak Lulus");

      const cleanEmail = stripMetadata(s.email) || null;
      const cleanPhone = stripMetadata(s.phone) || null;

      return {
        ...s,
        schools: schoolsJoin,
        email: cleanEmail,
        phone: cleanPhone,
        batch_id,
        mentor,
        city: city || schoolsJoin?.city || null,
        program_status,
        talent_pool_year,
        driving_r4,
        sim_a,
        sim_c,
        theory_score,
        interview_score,
        graduation_status,
      };
    });
  });

export const importStudentsBulk = createServerFn({ method: "POST" })
  .middleware([requireFirebaseAuth])
  .validator((input: unknown) =>
    z
      .object({
        students: z
          .array(
            z.object({
              batch_id: z.string().trim().nullable().optional().default("Batch 01"),
              school_name: z.string().trim().min(1),
              school_code: z.string().trim().nullable().optional().default(null),
              name: z.string().trim().min(1),
              mentor: z.string().trim().nullable().optional().default(null),
              city: z.string().trim().nullable().optional().default(null),
              competency: z.string().trim().nullable().optional().default("Kelas XII"),
              program_status: z.string().trim().nullable().optional().default("TalentPool"),
              talent_pool_year: z.string().trim().nullable().optional().default("2024"),
              student_number: z.string().trim().min(1),
              email: z.string().trim().nullable().optional().default(null),
              phone: z.string().trim().nullable().optional().default(null),
              driving_r4: z.string().trim().nullable().optional().default("Tidak Bisa"),
              sim_a: z.string().trim().nullable().optional().default("Tidak Memiliki"),
              sim_c: z.string().trim().nullable().optional().default("Tidak Memiliki"),
              birth_date: z.string().trim().nullable().optional().default(null),
              gender: z.enum(["L", "P"]).nullable().optional().default("L"),
              theory_score: z.string().trim().nullable().optional().default(null),
              interview_score: z.string().trim().nullable().optional().default(null),
              graduation_status: z.string().trim().nullable().optional().default("Lulus"),
              status: z.string().trim().default("Aktif Akademi"),
            }),
          )
          .min(1, "Minimal 1 data siswa untuk diimpor.")
          .max(1000, "Maksimal 1000 baris dalam satu kali impor."),
        upsert: z.boolean().default(true),
      })
      .parse(input),
  )
  .handler(async ({ data, context }) => {
    assertNotDemo(context);
    const { db, resolveCallerAccess, fetchAllDocs, commitInBatches, writeAuditLog } =
      await getOps();
    const caller = await resolveCallerAccess(db, context.userId, context.claims);
    assertAdminCaller(caller);

    const { students, upsert } = data;
    const now = new Date().toISOString();

    const existingSchools = await fetchAllDocs<{ name?: string; school_code?: string }>(
      db,
      "schools",
    );
    const schoolMapByName = new Map<string, string>();
    const schoolMapByCode = new Map<string, string>();

    existingSchools.forEach((sch) => {
      if (sch.name) schoolMapByName.set(sch.name.toLowerCase().trim(), sch.id);
      if (sch.school_code) schoolMapByCode.set(sch.school_code.toLowerCase().trim(), sch.id);
    });

    const missingSchools = new Map<string, { id: string; name: string; code: string }>();
    students.forEach((st, i) => {
      const codeKey = st.school_code ? st.school_code.toLowerCase().trim() : "";
      const nameKey = st.school_name.toLowerCase().trim();
      const matchedId = (codeKey && schoolMapByCode.get(codeKey)) || schoolMapByName.get(nameKey);

      if (!matchedId) {
        const uniqueKey = codeKey || nameKey;
        if (!missingSchools.has(uniqueKey)) {
          const finalCode =
            st.school_code?.trim() || `SCH-${Date.now().toString().slice(-4)}-${i + 1}`;
          missingSchools.set(uniqueKey, {
            id: globalThis.crypto.randomUUID(),
            name: st.school_name.trim(),
            code: finalCode,
          });
        }
      }
    });

    if (missingSchools.size > 0) {
      const schOps = Array.from(missingSchools.values()).map(
        (sch) => (b: FirebaseFirestore.WriteBatch) => {
          b.set(db.collection("schools").doc(sch.id), {
            id: sch.id,
            name: sch.name,
            school_code: sch.code,
            status: "ACTIVE",
            created_at: now,
            updated_at: now,
          });
        },
      );
      await commitInBatches(db, schOps);
      for (const sch of missingSchools.values()) {
        schoolMapByName.set(sch.name.toLowerCase().trim(), sch.id);
        schoolMapByCode.set(sch.code.toLowerCase().trim(), sch.id);
      }
    }

    const defaultSchoolId =
      existingSchools[0]?.id ?? Array.from(missingSchools.values())[0]?.id ?? null;

    const existingStudents = await fetchAllDocs<{
      school_id?: string;
      student_number?: string;
      created_at?: string;
    }>(db, "students");
    const bySchoolAndNumber = new Map<string, { id: string; created_at?: string }>();
    const byNumberOnly = new Map<string, { id: string; created_at?: string }>();
    for (const st of existingStudents) {
      const num = (st.student_number || "").toUpperCase().trim();
      const meta = { id: st.id, ...(st.created_at ? { created_at: st.created_at } : {}) };
      if (st.school_id && num) bySchoolAndNumber.set(`${st.school_id}_${num}`, meta);
      if (num && !byNumberOnly.has(num)) byNumberOnly.set(num, meta);
    }

    const studentOps: Array<(batch: FirebaseFirestore.WriteBatch) => void> = [];

    for (const st of students) {
      const codeKey = st.school_code ? st.school_code.toLowerCase().trim() : "";
      const nameKey = st.school_name.toLowerCase().trim();
      const schoolId =
        (codeKey && schoolMapByCode.get(codeKey)) ||
        schoolMapByName.get(nameKey) ||
        defaultSchoolId;

      const metaObj = {
        batch_id: st.batch_id || "Batch 01",
        mentor: st.mentor || null,
        city: st.city || null,
        program_status: st.program_status || "TalentPool",
        talent_pool_year: st.talent_pool_year || "2024",
        driving_r4: st.driving_r4 || "Tidak Bisa",
        sim_a: st.sim_a || "Tidak Memiliki",
        sim_c: st.sim_c || "Tidak Memiliki",
        theory_score: st.theory_score || null,
        interview_score: st.interview_score || null,
        graduation_status: st.graduation_status || "Lulus",
      };

      const metaTag = `<!--meta:${JSON.stringify(metaObj)}-->`;
      const emailWithMeta = st.email ? `${st.email} ${metaTag}` : metaTag;

      let formattedBirthDate: string | null = null;
      if (st.birth_date) {
        const raw = String(st.birth_date).trim();
        if (raw && raw !== "-" && raw !== "null") {
          if (/^\d{4,6}$/.test(raw)) {
            const serial = parseInt(raw, 10);
            const d = new Date((serial - 25569) * 86400 * 1000);
            if (!isNaN(d.getTime())) {
              formattedBirthDate = d.toISOString().split("T")[0] ?? null;
            }
          } else {
            const dmyMatch = raw.match(/^(\d{1,2})[/-](\d{1,2})[/-](\d{2,4})/);
            if (dmyMatch && dmyMatch[1] && dmyMatch[2] && dmyMatch[3]) {
              const day = parseInt(dmyMatch[1], 10);
              const month = parseInt(dmyMatch[2], 10);
              let year = parseInt(dmyMatch[3], 10);
              if (year < 100) year += 2000;
              if (
                month >= 1 &&
                month <= 12 &&
                day >= 1 &&
                day <= 31 &&
                year >= 1900 &&
                year <= 2100
              ) {
                formattedBirthDate = `${year}-${String(month).padStart(2, "0")}-${String(day).padStart(2, "0")}`;
              }
            } else {
              const ymdMatch = raw.match(/^(\d{4})[/-](\d{1,2})[/-](\d{1,2})/);
              if (ymdMatch && ymdMatch[1] && ymdMatch[2] && ymdMatch[3]) {
                const year = parseInt(ymdMatch[1], 10);
                const month = parseInt(ymdMatch[2], 10);
                const day = parseInt(ymdMatch[3], 10);
                if (
                  month >= 1 &&
                  month <= 12 &&
                  day >= 1 &&
                  day <= 31 &&
                  year >= 1900 &&
                  year <= 2100
                ) {
                  formattedBirthDate = `${year}-${String(month).padStart(2, "0")}-${String(day).padStart(2, "0")}`;
                }
              }
            }
          }
        }
      }

      const upperNum = st.student_number.toUpperCase().trim();
      const compositeKey = `${schoolId || ""}_${upperNum}`;
      const existing = upsert
        ? bySchoolAndNumber.get(compositeKey) || byNumberOnly.get(upperNum)
        : undefined;

      const docId = existing?.id || globalThis.crypto.randomUUID();
      if (!existing) {
        const refMeta = { id: docId, created_at: now };
        bySchoolAndNumber.set(compositeKey, refMeta);
        byNumberOnly.set(upperNum, refMeta);
      }

      const payload = {
        id: docId,
        name: st.name,
        student_number: upperNum,
        school_id: schoolId,
        gender: st.gender || "L",
        birth_date: formattedBirthDate,
        phone: st.phone || null,
        email: emailWithMeta,
        competency: st.competency || "Kelas XII",
        status: st.status || "ACTIVE",
        created_at: existing?.created_at ?? now,
        updated_at: now,
      };

      studentOps.push((b) => b.set(db.collection("students").doc(docId), payload, { merge: true }));
    }

    await commitInBatches(db, studentOps);
    const processedCount = students.length;

    await writeAuditLog(db, {
      user_id: context.userId,
      action: "IMPORT_EXCEL",
      entity: "student",
      entity_id: null,
      detail: `Import bulk ${processedCount} data siswa via Excel`,
    });

    return { success: true, count: processedCount };
  });

export const deleteStudent = createServerFn({ method: "POST" })
  .middleware([requireFirebaseAuth])
  .validator((input: unknown) =>
    z
      .object({
        id: z.string().min(1, "ID Siswa tidak valid."),
      })
      .parse(input),
  )
  .handler(async ({ data, context }) => {
    assertNotDemo(context);
    const { db, resolveCallerAccess, cascadeDeleteInternships, writeAuditLog } = await getOps();
    const caller = await resolveCallerAccess(db, context.userId, context.claims);
    assertAdminCaller(caller);

    try {
      const linkedInterns = await db
        .collection("internships")
        .where("student_id", "==", data.id)
        .get();
      await cascadeDeleteInternships(
        db,
        linkedInterns.docs.map((d) => d.id),
      );
      await db.collection("students").doc(data.id).delete();
    } catch (err: unknown) {
      throw new Error(`Gagal menghapus data siswa: ${getErrMsg(err)}`);
    }

    await writeAuditLog(db, {
      user_id: context.userId,
      action: "DELETE",
      entity: "student",
      entity_id: data.id,
      detail: `Menghapus data siswa ID ${data.id}`,
    });

    return { success: true };
  });

export const clearAllStudents = createServerFn({ method: "POST" })
  .middleware([requireFirebaseAuth])
  .handler(async ({ context }) => {
    assertNotDemo(context);
    const {
      db,
      resolveCallerAccess,
      fetchAllDocs,
      cascadeDeleteInternships,
      commitInBatches,
      writeAuditLog,
    } = await getOps();
    const caller = await resolveCallerAccess(db, context.userId, context.claims);
    assertAdminCaller(caller);

    try {
      const [allStudents, allInternships] = await Promise.all([
        fetchAllDocs(db, "students"),
        fetchAllDocs(db, "internships"),
      ]);
      await cascadeDeleteInternships(
        db,
        allInternships.map((i) => i.id),
      );
      await commitInBatches(
        db,
        allStudents.map((s) => (b) => b.delete(db.collection("students").doc(s.id))),
      );
    } catch (err: unknown) {
      throw new Error(`Gagal mengosongkan data siswa: ${getErrMsg(err)}`);
    }

    await writeAuditLog(db, {
      user_id: context.userId,
      action: "DELETE_ALL",
      entity: "student",
      entity_id: null,
      detail: "Mengosongkan semua data siswa untuk persiapan impor baru",
    });

    return { success: true };
  });

export const bulkUpdateStudentsStatus = createServerFn({ method: "POST" })
  .middleware([requireFirebaseAuth])
  .validator((input: unknown) =>
    z
      .object({
        ids: z.array(z.string().min(1)).min(1, "Pilih minimal 1 siswa"),
        status: z.string().trim().optional(),
        competency: z.string().trim().optional(),
      })
      .parse(input),
  )
  .handler(async ({ data, context }) => {
    assertNotDemo(context);
    const { db, resolveCallerAccess, fetchDocsByIds, commitInBatches, writeAuditLog } =
      await getOps();
    const caller = await resolveCallerAccess(db, context.userId, context.claims);
    assertAdminCaller(caller);

    const { ids, status, competency } = data;
    const existingMap = await fetchDocsByIds<Record<string, unknown>>(db, "students", ids);
    const now = new Date().toISOString();

    const ops: Array<(batch: FirebaseFirestore.WriteBatch) => void> = [];
    for (const st of existingMap.values()) {
      const sourceStr = `${st["email"] || ""} ${st["phone"] || ""}`;
      const match = sourceStr.match(/<!--meta:(.*?)-->/);
      let meta: Record<string, unknown> = {};
      if (match && match[1]) {
        try {
          meta = JSON.parse(match[1]);
        } catch {
          // ignore malformed metadata
        }
      }
      if (status) meta["program_status"] = status;
      const metaTag = `<!--meta:${JSON.stringify(meta)}-->`;
      const cleanEmail = st["email"]
        ? String(st["email"])
            .replace(/<!--meta:.*?-->/, "")
            .trim()
        : "";
      const newEmail = cleanEmail ? `${cleanEmail} ${metaTag}` : metaTag;

      const updatePayload: Record<string, unknown> = {
        email: newEmail,
        updated_at: now,
      };
      if (status) updatePayload["status"] = status;
      if (competency) updatePayload["competency"] = competency;

      ops.push((b) => b.update(db.collection("students").doc(st.id), updatePayload));
    }

    await commitInBatches(db, ops);

    await writeAuditLog(db, {
      user_id: context.userId,
      action: "BULK_UPDATE",
      entity: "student",
      entity_id: null,
      detail: `Bulk update ${ids.length} siswa status=${status || "-"} kelas=${competency || "-"}`,
    });

    return { success: true, count: ids.length };
  });

export const bulkDeleteStudents = createServerFn({ method: "POST" })
  .middleware([requireFirebaseAuth])
  .validator((input: unknown) =>
    z
      .object({
        ids: z.array(z.string().min(1)).min(1, "Pilih minimal 1 siswa"),
      })
      .parse(input),
  )
  .handler(async ({ data, context }) => {
    assertNotDemo(context);
    const {
      db,
      resolveCallerAccess,
      queryInChunks,
      cascadeDeleteInternships,
      commitInBatches,
      writeAuditLog,
    } = await getOps();
    const caller = await resolveCallerAccess(db, context.userId, context.claims);
    assertAdminCaller(caller);

    const linkedInterns = await queryInChunks(db, "internships", "student_id", data.ids);
    await cascadeDeleteInternships(
      db,
      linkedInterns.map((i) => i.id),
    );
    await commitInBatches(
      db,
      data.ids.map((id) => (b) => b.delete(db.collection("students").doc(id))),
    );

    await writeAuditLog(db, {
      user_id: context.userId,
      action: "BULK_DELETE",
      entity: "student",
      entity_id: null,
      detail: `Menghapus massal ${data.ids.length} data siswa`,
    });

    return { success: true, count: data.ids.length };
  });

export const saveStudent = createServerFn({ method: "POST" })
  .middleware([requireFirebaseAuth])
  .validator((input: unknown) =>
    z
      .object({
        id: z.string().min(1).optional(),
        school_id: z.string().min(1).optional(),
        student_number: z.string().trim().min(2).max(50),
        name: z.string().trim().min(2).max(150),
        gender: z.enum(["L", "P"]).nullable().default(null),
        birth_date: z.string().trim().nullable().default(null),
        phone: z.string().trim().max(50).nullable().default(null),
        email: z.string().trim().max(300).nullable().default(null),
        competency: z.string().trim().min(1).max(100),
        status: z.string().trim().default("Aktif Akademi"),
      })
      .parse(input),
  )
  .handler(async ({ data, context }) => {
    assertNotDemo(context);
    const { db, resolveCallerAccess, writeAuditLog } = await getOps();
    const caller = await resolveCallerAccess(db, context.userId, context.claims);

    const schoolId = caller.isAdmin ? data.school_id : (caller.schoolId ?? undefined);
    if (!schoolId) {
      throw new Error("Data siswa gagal disimpan: Sekolah tidak valid.");
    }

    const { id, ...rest } = data;
    const cleanEmail = rest.email
      ? rest.email
          .replace(/ı/g, "i")
          .replace(/İ/g, "I")
          .replace(/[\u200B-\u200D\uFEFF]/g, "")
          .trim()
      : null;

    let finalEmail = cleanEmail;
    let existingCreatedAt: string | undefined;
    if (id) {
      const existingSnap = await db.collection("students").doc(id).get();
      if (!existingSnap.exists) {
        throw new Error("Data siswa gagal disimpan: Data siswa tidak ditemukan.");
      }
      const existing = existingSnap.data() as Record<string, unknown>;
      if (!caller.isAdmin && existing["school_id"] !== caller.schoolId) {
        throw new Error("Anda tidak memiliki akses ke data ini.");
      }
      existingCreatedAt = existing["created_at"] as string | undefined;

      const sourceStr = `${existing["email"] || ""} ${existing["phone"] || ""}`;
      const match = sourceStr.match(/<!--meta:(.*?)-->/);
      let existingMeta: Record<string, unknown> = {};
      if (match && match[1]) {
        try {
          existingMeta = JSON.parse(match[1]);
        } catch {
          // ignore malformed metadata
        }
      }
      existingMeta["program_status"] = data.status;
      const metaTag = `<!--meta:${JSON.stringify(existingMeta)}-->`;
      finalEmail = finalEmail ? `${finalEmail} ${metaTag}` : metaTag;
    }

    const dupSnap = await db
      .collection("students")
      .where("school_id", "==", schoolId)
      .where("student_number", "==", rest.student_number)
      .get();
    if (dupSnap.docs.some((d) => d.id !== id)) {
      throw new Error("Data siswa gagal disimpan: NIS/Nomor siswa sudah terdaftar di sekolah ini.");
    }

    const now = new Date().toISOString();
    const docId = id || globalThis.crypto.randomUUID();

    await db
      .collection("students")
      .doc(docId)
      .set(
        {
          ...rest,
          id: docId,
          school_id: schoolId,
          email: finalEmail,
          created_at: existingCreatedAt ?? now,
          updated_at: now,
        },
        { merge: true },
      );

    await writeAuditLog(db, {
      user_id: context.userId,
      action: id ? "UPDATE" : "CREATE",
      entity: "student",
      entity_id: docId,
      detail: rest.name,
    });
    return { ok: true };
  });

export function cleanCompanyKey(str: string): string {
  if (!str) return "";
  return str
    .toLowerCase()
    .replace(/[\uFEFF\u200B-\u200D\u00A0]/g, "")
    .replace(/\b(pt|cv|tbk|persero|inc|corp|ltd)\b/g, "")
    .replace(/[^a-z0-9]/g, "")
    .trim();
}

export function findMatchingCompanyId(
  targetPkt: string,
  companies: Array<{
    id: string;
    name: string;
    company_code?: string | null;
    address?: string | null;
  }>,
): string | null {
  if (!targetPkt) return null;
  const rawClean = targetPkt.trim();
  const targetClean = cleanCompanyKey(rawClean);
  if (!targetClean) return null;

  for (const c of companies) {
    if (cleanCompanyKey(c.name) === targetClean) return c.id;
  }
  for (const c of companies) {
    if (c.company_code && cleanCompanyKey(c.company_code) === targetClean) return c.id;
  }
  for (const c of companies) {
    const rawAddr = c.address || "";
    if (rawAddr.includes("<!--meta:")) {
      try {
        const match = rawAddr.match(/<!--meta:(.*?)-->/);
        if (match && match[1]) {
          const meta = JSON.parse(match[1]);
          if (Array.isArray(meta.branches)) {
            for (const b of meta.branches) {
              if (b.branch_name && cleanCompanyKey(b.branch_name) === targetClean) return c.id;
            }
          }
        }
      } catch {
        // ignore malformed metadata
      }
    }
  }
  for (const c of companies) {
    const cClean = cleanCompanyKey(c.name);
    if (cClean && (targetClean.includes(cClean) || cClean.includes(targetClean))) return c.id;
  }
  for (const c of companies) {
    const rawAddr = c.address || "";
    if (rawAddr.includes("<!--meta:")) {
      try {
        const match = rawAddr.match(/<!--meta:(.*?)-->/);
        if (match && match[1]) {
          const meta = JSON.parse(match[1]);
          if (Array.isArray(meta.branches)) {
            for (const b of meta.branches) {
              if (b.branch_name) {
                const bClean = cleanCompanyKey(b.branch_name);
                if (bClean && (targetClean.includes(bClean) || bClean.includes(bClean))) {
                  // unreachable second clause avoided; preserve exact check below
                }
                if (bClean && (targetClean.includes(bClean) || bClean.includes(targetClean))) {
                  return c.id;
                }
              }
            }
          }
        }
      } catch {
        // ignore malformed metadata
      }
    }
  }
  for (const c of companies) {
    const codeClean = cleanCompanyKey(c.company_code || "");
    if (codeClean && codeClean.length >= 2 && targetClean.startsWith(codeClean)) return c.id;
  }
  return null;
}

export const listCompanies = createServerFn({ method: "GET" })
  .middleware([requireFirebaseAuth])
  .handler(async ({ context }) => {
    if (isDemoEmail(context.claims?.email)) {
      const demoInternships = DUMMY_INTERNSHIPS;
      return {
        companies: DUMMY_COMPANIES.map((comp) => {
          const branches = (comp.branches || []).map((b) => {
            const count = demoInternships.filter(
              (i) => i.target_pkt?.toLowerCase() === b.branch_name.toLowerCase(),
            ).length;
            return { ...b, internCount: count };
          });
          const totalInterns = branches.reduce((acc, b) => acc + (b.internCount || 0), 0);
          return {
            ...comp,
            branches,
            totalInterns,
          };
        }),
        quotas: [],
      };
    }

    const { db, fetchAllDocs } = await getOps();
    const [rawCompanies, rawQuotas, rawInternships] = await Promise.all([
      fetchAllDocs<Omit<CompanyDoc, "id">>(db, "companies"),
      fetchAllDocs<Omit<CompanyQuotaDoc, "id">>(db, "company_quotas"),
      fetchAllDocs<{
        company_id?: string | null;
        approval_note?: string | null;
        competency?: string;
        status?: string;
      }>(db, "internships"),
    ]);

    rawCompanies.sort((a, b) => (a.name || "").localeCompare(b.name || ""));
    rawQuotas.sort((a, b) => (a.competency || "").localeCompare(b.competency || ""));

    const directCompanyCounts = new Map<string, number>();
    const targetPktCounts = new Map<string, number>();

    for (const intern of rawInternships) {
      if (intern.company_id) {
        directCompanyCounts.set(
          intern.company_id,
          (directCompanyCounts.get(intern.company_id) || 0) + 1,
        );
      }
      const note = intern.approval_note || "";
      let targetPkt = "";
      if (note.includes("<!--meta:")) {
        try {
          const match = note.match(/<!--meta:(.*?)-->/);
          if (match && match[1]) {
            const meta = JSON.parse(match[1]);
            if (meta.target_pkt) targetPkt = String(meta.target_pkt).trim().toLowerCase();
          }
        } catch {
          // ignore malformed metadata
        }
      }
      if (targetPkt) {
        targetPktCounts.set(targetPkt, (targetPktCounts.get(targetPkt) || 0) + 1);
      }
    }

    const enrichedCompanies = rawCompanies.map((comp) => {
      const compId = comp.id;
      const compName = comp.name || "";
      const compCode = comp.company_code || "";

      const { cleanText: cleanAddress, metadata: meta } = extractMetadata<{
        branches?: CompanyBranchDoc[];
      }>(comp.address);

      let branches: CompanyBranchDoc[] = Array.isArray(meta?.branches) ? meta.branches : [];
      if (branches.length === 0 && cleanAddress) {
        branches = [
          {
            id: `b-${compId}-main`,
            branch_name: `${compCode || compName} - Pusat`,
            address: cleanAddress,
            city: comp.city || null,
            province: comp.province || null,
          },
        ];
      }

      const compDirectCount = directCompanyCounts.get(compId) || 0;
      const branchesWithCounts = branches.map((b) => {
        const bLower = b.branch_name.toLowerCase().trim();
        const bClean = cleanCompanyKey(b.branch_name);
        let count = targetPktCounts.get(bLower) || 0;

        if (count === 0 && bClean) {
          for (const [key, val] of targetPktCounts.entries()) {
            const kClean = cleanCompanyKey(key);
            if (
              kClean === bClean ||
              (kClean && bClean.includes(kClean)) ||
              (kClean && kClean.includes(bClean))
            ) {
              count += val;
            }
          }
        }
        return { ...b, internCount: count };
      });

      const branchSum = branchesWithCounts.reduce((acc, b) => acc + (b.internCount || 0), 0);
      const totalInterns = Math.max(compDirectCount, branchSum);

      if (
        branchesWithCounts.length === 1 &&
        branchesWithCounts[0] &&
        branchesWithCounts[0].internCount === 0 &&
        totalInterns > 0
      ) {
        branchesWithCounts[0].internCount = totalInterns;
      }

      return {
        ...comp,
        address: cleanAddress,
        branches: branchesWithCounts,
        totalInterns,
      };
    });

    return { companies: enrichedCompanies, quotas: rawQuotas };
  });

export const saveCompany = createServerFn({ method: "POST" })
  .middleware([requireFirebaseAuth])
  .validator((input: unknown) =>
    z
      .object({
        id: z.string().min(1).optional(),
        name: z.string().trim().min(2).max(150),
        company_code: z.string().trim().min(1).max(50),
        industry: z.string().trim().max(120).nullable().default(null),
        address: z.string().trim().max(1000).nullable().default(null),
        city: z.string().trim().max(80).nullable().default(null),
        province: z.string().trim().max(80).nullable().default(null),
        contact_name: z.string().trim().max(80).nullable().default(null),
        contact_email: z.string().trim().max(160).nullable().default(null),
        contact_phone: z.string().trim().max(30).nullable().default(null),
        status: z.enum(["ACTIVE", "INACTIVE"]).default("ACTIVE"),
        branches: z
          .array(
            z.object({
              id: z.string(),
              branch_name: z.string().trim().min(1),
              address: z.string().trim().min(1),
              city: z.string().trim().nullable().optional().default(null),
              province: z.string().trim().nullable().optional().default(null),
            }),
          )
          .optional(),
      })
      .parse(input),
  )
  .handler(async ({ data, context }) => {
    assertNotDemo(context);
    const { db, resolveCallerAccess, writeAuditLog } = await getOps();
    const caller = await resolveCallerAccess(db, context.userId, context.claims);
    assertAdminCaller(caller);

    const { id, branches, ...values } = data;
    const dupSnap = await db
      .collection("companies")
      .where("company_code", "==", values.company_code)
      .get();
    if (dupSnap.docs.some((d) => d.id !== id)) {
      throw new Error("Data perusahaan gagal disimpan: Kode perusahaan harus unik.");
    }

    let finalAddress = values.address || "";
    if (branches && branches.length > 0) {
      finalAddress = `${finalAddress} <!--meta:${JSON.stringify({ branches })}-->`.trim();
    } else if (id) {
      const existingSnap = await db.collection("companies").doc(id).get();
      const existingAddr = (existingSnap.data()?.["address"] as string | undefined) || "";
      const { metadata: existingMeta } = extractMetadata<{ branches?: unknown[] }>(existingAddr);
      if (existingMeta?.branches && existingMeta.branches.length > 0) {
        finalAddress =
          `${finalAddress} <!--meta:${JSON.stringify({ branches: existingMeta.branches })}-->`.trim();
      }
    }

    const now = new Date().toISOString();
    const docId = id || globalThis.crypto.randomUUID();
    if (id) {
      await db
        .collection("companies")
        .doc(id)
        .set({ ...values, id, address: finalAddress, updated_at: now }, { merge: true });
    } else {
      await db
        .collection("companies")
        .doc(docId)
        .set({
          ...values,
          id: docId,
          address: finalAddress,
          created_at: now,
          updated_at: now,
        });
    }

    await writeAuditLog(db, {
      user_id: context.userId,
      action: id ? "UPDATE" : "CREATE",
      entity: "company",
      entity_id: docId,
      detail: values.name,
    });
    return { ok: true };
  });

export const deleteCompany = createServerFn({ method: "POST" })
  .middleware([requireFirebaseAuth])
  .validator((input: unknown) => z.object({ id: z.string().min(1) }).parse(input))
  .handler(async ({ data, context }) => {
    assertNotDemo(context);
    const { db, resolveCallerAccess, commitInBatches, writeAuditLog } = await getOps();
    const caller = await resolveCallerAccess(db, context.userId, context.claims);
    assertAdminCaller(caller);

    try {
      const [quotas, demands, interns] = await Promise.all([
        db.collection("company_quotas").where("company_id", "==", data.id).get(),
        db.collection("competency_demand").where("company_id", "==", data.id).get(),
        db.collection("internships").where("company_id", "==", data.id).get(),
      ]);

      const now = new Date().toISOString();
      const ops: Array<(batch: FirebaseFirestore.WriteBatch) => void> = [];
      for (const q of quotas.docs)
        ops.push((b) => b.delete(db.collection("company_quotas").doc(q.id)));
      for (const d of demands.docs) {
        ops.push((b) => b.delete(db.collection("competency_demand").doc(d.id)));
      }
      for (const i of interns.docs) {
        ops.push((b) =>
          b.update(db.collection("internships").doc(i.id), { company_id: null, updated_at: now }),
        );
      }
      ops.push((b) => b.delete(db.collection("companies").doc(data.id)));

      await commitInBatches(db, ops);
    } catch (err: unknown) {
      throw new Error(`Gagal menghapus data perusahaan: ${getErrMsg(err)}`);
    }

    await writeAuditLog(db, {
      user_id: context.userId,
      action: "DELETE",
      entity: "company",
      entity_id: data.id,
      detail: "Menghapus data perusahaan dan cabangnya",
    });

    return { ok: true };
  });

export const bulkDeleteCompanies = createServerFn({ method: "POST" })
  .middleware([requireFirebaseAuth])
  .validator((input: unknown) => z.object({ ids: z.array(z.string().min(1)).min(1) }).parse(input))
  .handler(async ({ data, context }) => {
    assertNotDemo(context);
    const { db, resolveCallerAccess, queryInChunks, commitInBatches, writeAuditLog } =
      await getOps();
    const caller = await resolveCallerAccess(db, context.userId, context.claims);
    assertAdminCaller(caller);

    const { ids } = data;
    try {
      const [quotas, demands, interns] = await Promise.all([
        queryInChunks(db, "company_quotas", "company_id", ids),
        queryInChunks(db, "competency_demand", "company_id", ids),
        queryInChunks(db, "internships", "company_id", ids),
      ]);

      const now = new Date().toISOString();
      const ops: Array<(batch: FirebaseFirestore.WriteBatch) => void> = [];
      for (const q of quotas) ops.push((b) => b.delete(db.collection("company_quotas").doc(q.id)));
      for (const d of demands) {
        ops.push((b) => b.delete(db.collection("competency_demand").doc(d.id)));
      }
      for (const i of interns) {
        ops.push((b) =>
          b.update(db.collection("internships").doc(i.id), { company_id: null, updated_at: now }),
        );
      }
      for (const id of ids) ops.push((b) => b.delete(db.collection("companies").doc(id)));

      await commitInBatches(db, ops);
    } catch (err: unknown) {
      throw new Error(`Gagal menghapus data perusahaan/PKT terpilih: ${getErrMsg(err)}`);
    }

    await writeAuditLog(db, {
      user_id: context.userId,
      action: "BULK_DELETE",
      entity: "companies",
      entity_id: null,
      detail: `Hapus massal ${ids.length} data perusahaan/PKT`,
    });

    return { ok: true, count: ids.length };
  });

export const bulkUpdateCompaniesStatus = createServerFn({ method: "POST" })
  .middleware([requireFirebaseAuth])
  .validator((input: unknown) =>
    z
      .object({
        ids: z.array(z.string().min(1)).min(1),
        status: z.enum(["ACTIVE", "INACTIVE"]),
      })
      .parse(input),
  )
  .handler(async ({ data, context }) => {
    assertNotDemo(context);
    const { db, resolveCallerAccess, commitInBatches, writeAuditLog } = await getOps();
    const caller = await resolveCallerAccess(db, context.userId, context.claims);
    assertAdminCaller(caller);

    const { ids, status } = data;
    const now = new Date().toISOString();
    try {
      await commitInBatches(
        db,
        ids.map(
          (id) => (b) => b.update(db.collection("companies").doc(id), { status, updated_at: now }),
        ),
      );
    } catch (err: unknown) {
      throw new Error(`Gagal mengubah status perusahaan/PKT: ${getErrMsg(err)}`);
    }

    await writeAuditLog(db, {
      user_id: context.userId,
      action: "BULK_UPDATE_STATUS",
      entity: "companies",
      entity_id: null,
      detail: `Ubah status ${ids.length} data perusahaan/PKT menjadi ${status}`,
    });

    return { ok: true, count: ids.length };
  });

export const clearAllCompanies = createServerFn({ method: "POST" })
  .middleware([requireFirebaseAuth])
  .handler(async ({ context }) => {
    assertNotDemo(context);
    const { db, resolveCallerAccess, fetchAllDocs, commitInBatches, writeAuditLog } =
      await getOps();
    const caller = await resolveCallerAccess(db, context.userId, context.claims);
    assertAdminCaller(caller);

    try {
      const [quotas, demands, interns, companies] = await Promise.all([
        fetchAllDocs(db, "company_quotas"),
        fetchAllDocs(db, "competency_demand"),
        fetchAllDocs(db, "internships"),
        fetchAllDocs(db, "companies"),
      ]);

      const now = new Date().toISOString();
      const ops: Array<(batch: FirebaseFirestore.WriteBatch) => void> = [];
      for (const q of quotas) ops.push((b) => b.delete(db.collection("company_quotas").doc(q.id)));
      for (const d of demands) {
        ops.push((b) => b.delete(db.collection("competency_demand").doc(d.id)));
      }
      for (const i of interns) {
        ops.push((b) =>
          b.update(db.collection("internships").doc(i.id), { company_id: null, updated_at: now }),
        );
      }
      for (const c of companies) ops.push((b) => b.delete(db.collection("companies").doc(c.id)));

      await commitInBatches(db, ops);
    } catch (err: unknown) {
      throw new Error(`Gagal mengosongkan database perusahaan: ${getErrMsg(err)}`);
    }

    await writeAuditLog(db, {
      user_id: context.userId,
      action: "DELETE_ALL",
      entity: "companies",
      entity_id: null,
      detail: "Mengosongkan seluruh data perusahaan tempat magang untuk upload ulang",
    });

    return { ok: true };
  });

export const saveCompanyBranch = createServerFn({ method: "POST" })
  .middleware([requireFirebaseAuth])
  .validator((input: unknown) =>
    z
      .object({
        companyId: z.string().min(1),
        branch: z.object({
          id: z.string().optional(),
          branch_name: z.string().trim().min(1, "Nama Cabang PKT wajib diisi"),
          address: z.string().trim().min(1, "Alamat cabang wajib diisi"),
          city: z.string().trim().nullable().optional().default(null),
          province: z.string().trim().nullable().optional().default(null),
        }),
      })
      .parse(input),
  )
  .handler(async ({ data, context }) => {
    assertNotDemo(context);
    const { db, resolveCallerAccess } = await getOps();
    const caller = await resolveCallerAccess(db, context.userId, context.claims);
    assertAdminCaller(caller);

    const compSnap = await db.collection("companies").doc(data.companyId).get();
    if (!compSnap.exists) throw new Error("Perusahaan tidak ditemukan.");

    const comp = compSnap.data() as { address?: string | null };
    let rawAddress = comp.address || "";
    let branches: Array<Record<string, unknown>> = [];
    if (rawAddress.includes("<!--meta:")) {
      try {
        const match = rawAddress.match(/<!--meta:(.*?)-->/);
        if (match && match[1]) {
          const meta = JSON.parse(match[1]);
          if (Array.isArray(meta.branches)) branches = meta.branches;
        }
      } catch {
        // ignore malformed metadata
      }
      rawAddress = rawAddress.replace(/<!--meta:.*?-->/, "").trim();
    }

    const branchId = data.branch.id || `branch-${Date.now()}`;
    const branchItem = {
      id: branchId,
      branch_name: data.branch.branch_name,
      address: data.branch.address,
      city: data.branch.city || null,
      province: data.branch.province || null,
    };

    const existingIdx = branches.findIndex((b) => b["id"] === branchId);
    if (existingIdx >= 0) {
      branches[existingIdx] = branchItem;
    } else {
      branches.push(branchItem);
    }

    const newAddress = `${rawAddress} <!--meta:${JSON.stringify({ branches })}-->`.trim();
    await db
      .collection("companies")
      .doc(data.companyId)
      .update({ address: newAddress, updated_at: new Date().toISOString() });

    return { ok: true };
  });

export const deleteCompanyBranch = createServerFn({ method: "POST" })
  .middleware([requireFirebaseAuth])
  .validator((input: unknown) =>
    z
      .object({
        companyId: z.string().min(1),
        branchId: z.string(),
      })
      .parse(input),
  )
  .handler(async ({ data, context }) => {
    assertNotDemo(context);
    const { db, resolveCallerAccess } = await getOps();
    const caller = await resolveCallerAccess(db, context.userId, context.claims);
    assertAdminCaller(caller);

    const compSnap = await db.collection("companies").doc(data.companyId).get();
    if (!compSnap.exists) throw new Error("Perusahaan tidak ditemukan.");

    const comp = compSnap.data() as { address?: string | null };
    let rawAddress = comp.address || "";
    let branches: Array<Record<string, unknown>> = [];
    if (rawAddress.includes("<!--meta:")) {
      try {
        const match = rawAddress.match(/<!--meta:(.*?)-->/);
        if (match && match[1]) {
          const meta = JSON.parse(match[1]);
          if (Array.isArray(meta.branches)) branches = meta.branches;
        }
      } catch {
        // ignore malformed metadata
      }
      rawAddress = rawAddress.replace(/<!--meta:.*?-->/, "").trim();
    }

    branches = branches.filter((b) => b["id"] !== data.branchId);
    const newAddress =
      branches.length > 0
        ? `${rawAddress} <!--meta:${JSON.stringify({ branches })}-->`.trim()
        : rawAddress;

    await db
      .collection("companies")
      .doc(data.companyId)
      .update({ address: newAddress, updated_at: new Date().toISOString() });

    return { ok: true };
  });

export const importCompanyBranchesBulk = createServerFn({ method: "POST" })
  .middleware([requireFirebaseAuth])
  .validator((input: unknown) =>
    z
      .object({
        items: z.array(
          z.object({
            company_name: z.string().trim().min(1),
            branch_name: z.string().trim().min(1),
            address: z.string().trim().min(1),
          }),
        ),
      })
      .parse(input),
  )
  .handler(async ({ data, context }) => {
    assertNotDemo(context);
    const { db, resolveCallerAccess, fetchAllDocs, commitInBatches, writeAuditLog } =
      await getOps();
    const caller = await resolveCallerAccess(db, context.userId, context.claims);
    assertAdminCaller(caller);

    const { items } = data;
    if (items.length === 0) return { success: true, count: 0 };

    const grouped = new Map<string, Array<{ branch_name: string; address: string }>>();
    for (const item of items) {
      const cName = item.company_name.trim();
      if (!grouped.has(cName)) grouped.set(cName, []);
      grouped.get(cName)!.push({
        branch_name: item.branch_name.trim(),
        address: item.address.trim(),
      });
    }

    const [existingCompanies, allInterns] = await Promise.all([
      fetchAllDocs<{ name?: string; company_code?: string; address?: string | null }>(
        db,
        "companies",
      ),
      fetchAllDocs<{ approval_note?: string | null; company_id?: string | null }>(
        db,
        "internships",
      ),
    ]);

    const existingMap = new Map<string, (typeof existingCompanies)[number]>();
    existingCompanies.forEach((c) => {
      if (c.name) existingMap.set(c.name.toLowerCase().trim(), c);
    });

    const now = new Date().toISOString();
    const ops: Array<(batch: FirebaseFirestore.WriteBatch) => void> = [];
    let processedCount = 0;

    for (const [companyName, branchList] of grouped.entries()) {
      const cLower = companyName.toLowerCase().trim();
      let companyId: string;
      let rawAddress = "";
      let existingBranches: Array<Record<string, unknown>> = [];
      let isNewCompany = false;

      if (existingMap.has(cLower)) {
        const existing = existingMap.get(cLower)!;
        companyId = existing.id;
        rawAddress = existing.address || "";
        if (rawAddress.includes("<!--meta:")) {
          try {
            const match = rawAddress.match(/<!--meta:(.*?)-->/);
            if (match && match[1]) {
              const meta = JSON.parse(match[1]);
              if (Array.isArray(meta.branches)) existingBranches = meta.branches;
            }
          } catch {
            // ignore malformed metadata
          }
          rawAddress = rawAddress.replace(/<!--meta:.*?-->/, "").trim();
        }
      } else {
        isNewCompany = true;
        companyId = globalThis.crypto.randomUUID();
        rawAddress = branchList[0]?.address || "-";
      }

      const branchMap = new Map<string, Record<string, unknown>>();
      existingBranches.forEach((b) =>
        branchMap.set(
          String(b["branch_name"] || "")
            .toLowerCase()
            .trim(),
          b,
        ),
      );

      branchList.forEach((b, idx) => {
        const bLower = b.branch_name.toLowerCase().trim();
        branchMap.set(bLower, {
          id: branchMap.get(bLower)?.["id"] || `branch-${Date.now()}-${idx}`,
          branch_name: b.branch_name,
          address: b.address,
        });
      });

      const mergedBranches = Array.from(branchMap.values());
      const newAddress =
        `${rawAddress} <!--meta:${JSON.stringify({ branches: mergedBranches })}-->`.trim();

      if (isNewCompany) {
        const code = companyName
          .split(" ")
          .map((w) => w[0])
          .join("")
          .toUpperCase()
          .slice(0, 10);
        ops.push((b) =>
          b.set(db.collection("companies").doc(companyId), {
            id: companyId,
            name: companyName,
            company_code: code || `PKT-${Date.now().toString().slice(-4)}`,
            address: newAddress,
            status: "ACTIVE",
            created_at: now,
            updated_at: now,
          }),
        );
      } else {
        ops.push((b) =>
          b.update(db.collection("companies").doc(companyId), {
            address: newAddress,
            updated_at: now,
          }),
        );
      }

      for (const intern of allInterns) {
        const note = intern.approval_note || "";
        let targetPkt = "";
        if (note.includes("<!--meta:")) {
          try {
            const match = note.match(/<!--meta:(.*?)-->/);
            if (match && match[1]) {
              const meta = JSON.parse(match[1]);
              if (meta.target_pkt) targetPkt = String(meta.target_pkt).trim().toLowerCase();
            }
          } catch {
            // ignore malformed metadata
          }
        }
        if (targetPkt) {
          const matchesThisComp = mergedBranches.some((b) => {
            const bName = String(b["branch_name"] || "")
              .toLowerCase()
              .trim();
            return (
              bName === targetPkt ||
              bName.includes(targetPkt) ||
              targetPkt.includes(bName) ||
              companyName.toLowerCase().includes(targetPkt)
            );
          });
          if (matchesThisComp && intern.company_id !== companyId) {
            ops.push((b) =>
              b.update(db.collection("internships").doc(intern.id), {
                company_id: companyId,
                updated_at: now,
              }),
            );
          }
        }
      }

      processedCount += branchList.length;
    }

    await commitInBatches(db, ops);

    await writeAuditLog(db, {
      user_id: context.userId,
      action: "IMPORT_EXCEL",
      entity: "company_branches",
      entity_id: null,
      detail: `Import bulk ${processedCount} data cabang PKT perusahaan`,
    });

    return { success: true, count: processedCount };
  });

export const seedDefaultCompaniesAndBranches = createServerFn({ method: "POST" })
  .middleware([requireFirebaseAuth])
  .handler(async ({ context }) => {
    assertNotDemo(context);
    const { db, resolveCallerAccess, fetchAllDocs } = await getOps();
    const caller = await resolveCallerAccess(db, context.userId, context.claims);
    assertAdminCaller(caller);

    const kja = DUMMY_COMPANIES.find((c) => c.company_code === "KJA");
    const acs = DUMMY_COMPANIES.find((c) => c.company_code === "ACS");
    const toSeed = [kja, acs].filter(Boolean);

    const existingCompanies = await fetchAllDocs<{ name?: string }>(db, "companies");
    const now = new Date().toISOString();

    for (const comp of toSeed) {
      if (!comp) continue;
      const existing = existingCompanies.find(
        (c) => (c.name || "").toLowerCase() === comp.name.toLowerCase(),
      );

      const metaTag = `<!--meta:${JSON.stringify({ branches: comp.branches })}-->`;
      const finalAddress = `${comp.address} ${metaTag}`.trim();

      if (existing) {
        await db.collection("companies").doc(existing.id).set(
          {
            company_code: comp.company_code,
            industry: comp.industry,
            address: finalAddress,
            city: comp.city,
            province: comp.province,
            status: "ACTIVE",
            updated_at: now,
          },
          { merge: true },
        );
      } else {
        const docId = globalThis.crypto.randomUUID();
        await db.collection("companies").doc(docId).set({
          id: docId,
          name: comp.name,
          company_code: comp.company_code,
          industry: comp.industry,
          address: finalAddress,
          city: comp.city,
          province: comp.province,
          status: "ACTIVE",
          created_at: now,
          updated_at: now,
        });
      }
    }

    return { success: true };
  });

export const saveQuota = createServerFn({ method: "POST" })
  .middleware([requireFirebaseAuth])
  .validator((input: unknown) =>
    z
      .object({
        id: z.string().min(1).optional(),
        company_id: z.string().min(1),
        competency: z.string().trim().min(2).max(80),
        period: z
          .string()
          .trim()
          .regex(/^\d{4}-S[12]$/, "Format periode: 2026-S1"),
        quota: z.number().int().min(0).max(999),
      })
      .parse(input),
  )
  .handler(async ({ data, context }) => {
    assertNotDemo(context);
    const { db, resolveCallerAccess, quotaDocId } = await getOps();
    const caller = await resolveCallerAccess(db, context.userId, context.claims);
    assertAdminCaller(caller);

    const { id, company_id, competency, period, quota } = data;
    const targetDocId = quotaDocId(company_id, competency, period);
    const targetRef = db.collection("company_quotas").doc(targetDocId);
    const targetSnap = await targetRef.get();
    const now = new Date().toISOString();

    if (id) {
      if (id !== targetDocId && targetSnap.exists) {
        throw new Error(
          "Kuota gagal disimpan. Kombinasi perusahaan, kompetensi, dan periode harus unik.",
        );
      }
      const oldSnap = await db.collection("company_quotas").doc(id).get();
      const oldData = oldSnap.exists ? (oldSnap.data() as Record<string, unknown>) : {};
      await targetRef.set(
        {
          id: targetDocId,
          company_id,
          competency,
          period,
          quota,
          used_quota: Number(oldData["used_quota"] ?? 0),
          created_at: (oldData["created_at"] as string | undefined) ?? now,
          updated_at: now,
        },
        { merge: true },
      );
      if (id !== targetDocId && oldSnap.exists) {
        await db.collection("company_quotas").doc(id).delete();
      }
    } else {
      if (targetSnap.exists) {
        throw new Error(
          "Kuota gagal disimpan. Kombinasi perusahaan, kompetensi, dan periode harus unik.",
        );
      }
      await targetRef.set({
        id: targetDocId,
        company_id,
        competency,
        period,
        quota,
        used_quota: 0,
        created_at: now,
        updated_at: now,
      });
    }

    return { ok: true };
  });

export function normalizeInternshipStatus(raw: unknown, fallback: string = "Peserta Baru"): string {
  if (!raw) return fallback;
  const str = String(raw).trim();
  const lower = str.toLowerCase();

  if (
    lower.includes("pengganti") ||
    lower.includes("ganti") ||
    lower.includes("substitusi") ||
    lower.includes("replacement") ||
    lower === "pp"
  ) {
    return "Peserta Pengganti";
  }
  if (
    lower.includes("baru") ||
    lower.includes("new") ||
    lower.includes("reguler") ||
    lower === "pb"
  ) {
    return "Peserta Baru";
  }
  if (lower.includes("selesai") || lower.includes("lulus") || lower.includes("completed")) {
    return "Selesai";
  }
  if (
    lower.includes("mundur") ||
    lower.includes("keluar") ||
    lower.includes("batal") ||
    lower.includes("drop") ||
    lower === "do"
  ) {
    return "Mundur";
  }
  if (lower.includes("aktif") || lower.includes("sedang")) {
    return "Aktif Magang";
  }
  if (lower.startsWith("kelas") || lower.includes("alumni") || lower.includes("siswa")) {
    return fallback;
  }
  return str || fallback;
}

interface InternshipListItem {
  id: string;
  student_id: string;
  company_id: string;
  school_id: string;
  competency: string;
  status: string;
  period: string | null;
  start_date: string | null;
  end_date: string | null;
  approval_note: string | null;
  rejection_note: string | null;
  batch_no: string;
  training_center: string;
  student_name: string;
  participant_name?: string;
  mentor: string | null;
  city: string | null;
  driving_skill: string;
  student_status: string;
  target_pkt: string;
  jobdesk: string;
  placement_month: string;
  email: string | null;
  phone: string | null;
  internship_status: string;
  created_at?: string;
  updated_at?: string;
  students: {
    id?: string;
    name: string | null;
    student_number: string | null;
    email?: string | null;
    phone?: string | null;
    competency?: string | null;
    birth_date?: string | null;
    gender?: string | null;
  } | null;
  schools: {
    id?: string;
    name: string | null;
    city?: string | null;
    school_code?: string | null;
  } | null;
  companies: {
    id?: string;
    name: string | null;
    city?: string | null;
  } | null;
  evaluations: { final_score?: number | null } | null;
}

export const listInternships = createServerFn({ method: "GET" })
  .middleware([requireFirebaseAuth])
  .handler(async ({ context }): Promise<InternshipListItem[]> => {
    if (isDemoEmail(context.claims?.email)) {
      return DUMMY_INTERNSHIPS.map((d): InternshipListItem => ({
        ...d,
        student_name: d.participant_name,
        period: null,
        start_date: null,
        end_date: null,
        approval_note: null,
        rejection_note: null,
        evaluations: null,
      }));
    }

    type RawInternshipItem = {
      id: string;
      student_id: string;
      company_id: string;
      school_id: string;
      competency: string;
      status: string;
      period: string | null;
      start_date: string | null;
      end_date: string | null;
      approval_note: string | null;
      rejection_note: string | null;
      created_at?: string;
      updated_at?: string;
      students: InternshipListItem["students"];
      schools: InternshipListItem["schools"];
      companies: InternshipListItem["companies"];
      evaluations: InternshipListItem["evaluations"];
    };

    let rawData: RawInternshipItem[] = [];
    try {
      const { db, resolveCallerAccess, fetchAllDocs, fetchDocsByIds } = await getOps();
      const caller = await resolveCallerAccess(db, context.userId, context.claims);

      let internships: Array<Record<string, unknown> & { id: string }>;
      if (caller.isAdmin) {
        internships = await fetchAllDocs<Record<string, unknown>>(db, "internships");
      } else if (caller.schoolId) {
        const snap = await db
          .collection("internships")
          .where("school_id", "==", caller.schoolId)
          .get();
        internships = snap.docs.map((d) => ({
          ...(d.data() as Record<string, unknown>),
          id: d.id,
        }));
      } else {
        internships = [];
      }

      internships.sort((a, b) =>
        String(b["created_at"] || "").localeCompare(String(a["created_at"] || "")),
      );

      const studentIds = internships
        .map((i) => i["student_id"] as string | undefined)
        .filter((v): v is string => Boolean(v));
      const schoolIds = internships
        .map((i) => i["school_id"] as string | undefined)
        .filter((v): v is string => Boolean(v));
      const companyIds = internships
        .map((i) => i["company_id"] as string | undefined)
        .filter((v): v is string => Boolean(v));
      const internshipIds = internships.map((i) => i.id);

      const [studentMap, schoolMap, companyMap, evalMap] = await Promise.all([
        fetchDocsByIds<Record<string, unknown>>(db, "students", studentIds),
        fetchDocsByIds<Record<string, unknown>>(db, "schools", schoolIds),
        fetchDocsByIds<Record<string, unknown>>(db, "companies", companyIds),
        fetchDocsByIds<Record<string, unknown>>(db, "evaluations", internshipIds),
      ]);

      rawData = internships.map((item) => {
        const stu = item["student_id"] ? studentMap.get(String(item["student_id"])) : undefined;
        const sch = item["school_id"] ? schoolMap.get(String(item["school_id"])) : undefined;
        const comp = item["company_id"] ? companyMap.get(String(item["company_id"])) : undefined;
        const ev = evalMap.get(item.id);

        return {
          id: item.id,
          student_id: String(item["student_id"] ?? ""),
          company_id: String(item["company_id"] ?? ""),
          school_id: String(item["school_id"] ?? ""),
          competency: String(item["competency"] ?? ""),
          status: String(item["status"] ?? "SUBMITTED"),
          period: (item["period"] as string | null) ?? null,
          start_date: (item["start_date"] as string | null) ?? null,
          end_date: (item["end_date"] as string | null) ?? null,
          approval_note: (item["approval_note"] as string | null) ?? null,
          rejection_note: (item["rejection_note"] as string | null) ?? null,
          ...(typeof item["created_at"] === "string" ? { created_at: item["created_at"] } : {}),
          ...(typeof item["updated_at"] === "string" ? { updated_at: item["updated_at"] } : {}),
          students: stu
            ? {
                id: stu.id,
                name: (stu["name"] as string | null) ?? null,
                student_number: (stu["student_number"] as string | null) ?? null,
                email: (stu["email"] as string | null) ?? null,
                phone: (stu["phone"] as string | null) ?? null,
                competency: (stu["competency"] as string | null) ?? null,
                birth_date: (stu["birth_date"] as string | null) ?? null,
                gender: (stu["gender"] as string | null) ?? null,
              }
            : null,
          schools: sch
            ? {
                id: sch.id,
                name: (sch["name"] as string | null) ?? null,
                city: (sch["city"] as string | null) ?? null,
                school_code: (sch["school_code"] as string | null) ?? null,
              }
            : null,
          companies: comp
            ? {
                id: comp.id,
                name: (comp["name"] as string | null) ?? null,
                city: (comp["city"] as string | null) ?? null,
              }
            : null,
          evaluations: ev ? { final_score: Number(ev["final_score"] ?? 0) } : null,
        };
      });
    } catch (err) {
      console.warn("listInternships error, returning empty list fallback:", err);
      rawData = [];
    }

    return rawData.map((item): InternshipListItem => {
      let batch_no = "Intra 3";
      let training_center = item.schools?.name || "-";
      let student_name = item.students?.name || "-";
      let mentor: string | null = null;
      let city = item.schools?.city || null;
      let driving_skill = "Siswa Aktif";
      let student_status = item.students?.competency || "Kelas XII";
      let target_pkt = item.companies?.name || "SSI - Pusat";
      let jobdesk = item.competency || "CPC";
      let placement_month = item.start_date || "02 Januari 2025";
      let email = item.students?.email || null;
      let phone = item.students?.phone || null;
      let internship_status =
        item.status === "ACTIVE"
          ? "Peserta Baru"
          : item.status === "COMPLETED"
            ? "Selesai"
            : "Peserta Baru";

      const note = item.approval_note || "";
      if (note.includes("<!--meta:")) {
        try {
          const match = note.match(/<!--meta:(.*?)-->/);
          if (match && match[1]) {
            const meta = JSON.parse(match[1]);
            if (meta.batch_no) batch_no = meta.batch_no;
            if (meta.training_center) training_center = meta.training_center;
            if (meta.student_name) student_name = meta.student_name;
            if (meta.mentor) mentor = meta.mentor;
            if (meta.city) city = meta.city;
            if (meta.driving_skill) driving_skill = meta.driving_skill;
            if (meta.student_status) student_status = meta.student_status;
            if (meta.target_pkt) target_pkt = meta.target_pkt;
            if (meta.jobdesk) jobdesk = meta.jobdesk;
            if (meta.placement_month) placement_month = meta.placement_month;
            if (meta.email) email = meta.email;
            if (meta.phone) phone = meta.phone;
            if (meta.internship_status) internship_status = meta.internship_status;
          }
        } catch {
          // ignore malformed metadata
        }
      }

      if (email && typeof email === "string" && email.includes("<!--meta:")) {
        email = email.replace(/<!--meta:.*?-->/, "").trim() || null;
      }

      internship_status = normalizeInternshipStatus(internship_status, "Peserta Baru");

      return {
        ...item,
        batch_no,
        training_center,
        student_name,
        mentor,
        city,
        driving_skill,
        student_status,
        target_pkt,
        jobdesk,
        placement_month,
        email,
        phone,
        internship_status,
      };
    });
  });

export const importInternshipsBulk = createServerFn({ method: "POST" })
  .middleware([requireFirebaseAuth])
  .validator((input: unknown) =>
    z
      .object({
        items: z
          .array(
            z.object({
              batch_no: z.string().trim().default("Intra 3"),
              training_center: z.string().trim().min(1),
              student_name: z.string().trim().min(1),
              mentor: z.string().trim().nullable().optional().default(null),
              city: z.string().trim().nullable().optional().default(null),
              driving_skill: z.string().trim().nullable().optional().default("Siswa Aktif"),
              student_status: z.string().trim().nullable().optional().default("Kelas XII"),
              target_pkt: z.string().trim().min(1),
              jobdesk: z.string().trim().nullable().optional().default("CPC"),
              placement_month: z.string().trim().nullable().optional().default("02 Januari 2025"),
              email: z.string().trim().nullable().optional().default(null),
              phone: z.string().trim().nullable().optional().default(null),
              internship_status: z.string().trim().default("Peserta Baru"),
            }),
          )
          .min(1, "Minimal 1 data peserta magang untuk diimpor.")
          .max(1000, "Maksimal 1000 baris dalam satu kali impor."),
        upsert: z.boolean().default(true),
      })
      .parse(input),
  )
  .handler(async ({ data, context }) => {
    assertNotDemo(context);
    const { db, resolveCallerAccess, fetchAllDocs, commitInBatches, writeAuditLog } =
      await getOps();
    const caller = await resolveCallerAccess(db, context.userId, context.claims);
    assertAdminCaller(caller);

    const { items, upsert } = data;
    const now = new Date().toISOString();

    const [schoolsList, companiesList, existingStudents, existingInternships] = await Promise.all([
      fetchAllDocs<{ name: string; school_code?: string }>(db, "schools"),
      fetchAllDocs<{
        id: string;
        name: string;
        company_code?: string | null;
        address?: string | null;
      }>(db, "companies"),
      fetchAllDocs<{ name: string; school_id?: string; student_number?: string }>(db, "students"),
      fetchAllDocs<{ student_id?: string; created_at?: string }>(db, "internships"),
    ]);

    const schoolMap = new Map<string, string>();
    schoolsList.forEach((s) => schoolMap.set(s.name.toLowerCase().trim(), s.id));

    const ops: Array<(batch: FirebaseFirestore.WriteBatch) => void> = [];

    // Create missing schools
    let codeIdx = schoolMap.size + 1;
    for (const item of items) {
      const key = item.training_center.toLowerCase().trim();
      if (!schoolMap.has(key)) {
        const schId = globalThis.crypto.randomUUID();
        schoolMap.set(key, schId);
        ops.push((b) =>
          b.set(db.collection("schools").doc(schId), {
            id: schId,
            name: item.training_center.trim(),
            school_code: `TC-${String(codeIdx++).padStart(3, "0")}`,
            city: item.city || "Indonesia",
            status: "ACTIVE",
            created_at: now,
            updated_at: now,
          }),
        );
      }
    }

    // Match or create missing companies
    const existingCompanies = [...companiesList];
    const resolvedCompanyMap = new Map<string, string>();
    let compIdx = existingCompanies.length + 1;
    for (const item of items) {
      const rawTarget = item.target_pkt.trim();
      const key = rawTarget.toLowerCase();
      if (resolvedCompanyMap.has(key)) continue;

      const matchedId = findMatchingCompanyId(rawTarget, existingCompanies);
      if (matchedId) {
        resolvedCompanyMap.set(key, matchedId);
      } else {
        const compId = globalThis.crypto.randomUUID();
        const newComp = {
          id: compId,
          name: rawTarget,
          company_code: `PKT-${String(compIdx++).padStart(3, "0")}`,
          city: item.city || "Indonesia",
          industry: "Perbankan / Pengelolaan Kas",
          status: "ACTIVE",
          created_at: now,
          updated_at: now,
        };
        resolvedCompanyMap.set(key, compId);
        existingCompanies.push(newComp);
        ops.push((b) => b.set(db.collection("companies").doc(compId), newComp));
      }
    }

    // Match or create missing students
    const studentMap = new Map<string, string>();
    existingStudents.forEach((st) => {
      studentMap.set(`${st.school_id}_${st.name.toLowerCase().trim()}`, st.id);
    });

    for (const item of items) {
      const schoolId = schoolMap.get(item.training_center.toLowerCase().trim());
      if (!schoolId) continue;
      const stKey = `${schoolId}_${item.student_name.toLowerCase().trim()}`;
      if (!studentMap.has(stKey)) {
        const stuId = globalThis.crypto.randomUUID();
        const nameSlug = item.student_name
          .toUpperCase()
          .replace(/[^A-Z0-9]/g, "")
          .slice(0, 20);
        const stuNumber = `${nameSlug}-${String(studentMap.size + 1).padStart(3, "0")}`;
        studentMap.set(stKey, stuId);
        ops.push((b) =>
          b.set(db.collection("students").doc(stuId), {
            id: stuId,
            school_id: schoolId,
            student_number: stuNumber,
            name: item.student_name.trim(),
            competency: item.student_status || "Kelas XII",
            status: "Aktif Akademi",
            phone: item.phone || null,
            email: item.email || null,
            created_at: now,
            updated_at: now,
          }),
        );
      }
    }

    const existingInternshipMap = new Map<string, { id: string; created_at?: string }>();
    for (const intItem of existingInternships) {
      if (intItem.student_id) {
        existingInternshipMap.set(intItem.student_id, {
          id: intItem.id,
          ...(intItem.created_at ? { created_at: intItem.created_at } : {}),
        });
      }
    }

    let totalProcessed = 0;
    for (const item of items) {
      const schoolId = schoolMap.get(item.training_center.toLowerCase().trim());
      const rawTarget = item.target_pkt.trim().toLowerCase();
      const companyId =
        resolvedCompanyMap.get(rawTarget) ||
        findMatchingCompanyId(item.target_pkt, existingCompanies);
      if (!schoolId || !companyId) continue;

      const studentId = studentMap.get(`${schoolId}_${item.student_name.toLowerCase().trim()}`);
      if (!studentId) continue;

      const metaObj = {
        batch_no: item.batch_no,
        training_center: item.training_center,
        student_name: item.student_name,
        mentor: item.mentor,
        city: item.city,
        driving_skill: item.driving_skill,
        student_status: item.student_status,
        target_pkt: item.target_pkt,
        jobdesk: item.jobdesk,
        placement_month: item.placement_month,
        email: item.email,
        phone: item.phone,
        internship_status: normalizeInternshipStatus(item.internship_status, "Peserta Baru"),
      };
      const metaTag = `<!--meta:${JSON.stringify(metaObj)}-->`;

      const existing = existingInternshipMap.get(studentId);
      if (existing) {
        if (!upsert) continue;
        ops.push((b) =>
          b.set(
            db.collection("internships").doc(existing.id),
            {
              company_id: companyId,
              school_id: schoolId,
              competency: item.jobdesk || "CPC",
              period: item.batch_no || "2025-S1",
              status: "ACTIVE",
              approval_note: metaTag,
              updated_at: now,
            },
            { merge: true },
          ),
        );
        totalProcessed += 1;
      } else {
        const newId = globalThis.crypto.randomUUID();
        existingInternshipMap.set(studentId, { id: newId, created_at: now });
        ops.push((b) =>
          b.set(db.collection("internships").doc(newId), {
            id: newId,
            student_id: studentId,
            company_id: companyId,
            school_id: schoolId,
            competency: item.jobdesk || "CPC",
            period: item.batch_no || "2025-S1",
            start_date: "2025-01-02",
            end_date: "2025-06-30",
            status: "ACTIVE",
            approval_note: metaTag,
            submitted_by: context.userId,
            approved_by: null,
            rejection_note: null,
            created_at: now,
            updated_at: now,
          }),
        );
        totalProcessed += 1;
      }
    }

    await commitInBatches(db, ops);

    await writeAuditLog(db, {
      user_id: context.userId,
      action: "IMPORT",
      entity: "internship",
      entity_id: null,
      detail: `Impor massal ${totalProcessed} data peserta magang dari Excel`,
    });

    return { success: true, count: totalProcessed };
  });

export const saveInternshipParticipant = createServerFn({ method: "POST" })
  .middleware([requireFirebaseAuth])
  .validator((input: unknown) =>
    z
      .object({
        id: z.string().min(1).optional(),
        batch_no: z.string().trim().default("Intra 3"),
        training_center: z.string().trim().min(1),
        student_name: z.string().trim().min(1),
        mentor: z.string().trim().nullable().default(null),
        city: z.string().trim().nullable().default(null),
        driving_skill: z.string().trim().nullable().default("Siswa Aktif"),
        student_status: z.string().trim().nullable().default("Kelas XII"),
        target_pkt: z.string().trim().min(1),
        jobdesk: z.string().trim().nullable().default("CPC"),
        placement_month: z.string().trim().nullable().default("02 Januari 2025"),
        email: z.string().trim().nullable().default(null),
        phone: z.string().trim().nullable().default(null),
        internship_status: z.string().trim().default("Peserta Baru"),
      })
      .parse(input),
  )
  .handler(async ({ data, context }) => {
    assertNotDemo(context);
    const { db, resolveCallerAccess, fetchAllDocs } = await getOps();
    const caller = await resolveCallerAccess(db, context.userId, context.claims);
    assertAdminCaller(caller);

    const now = new Date().toISOString();
    const [allSchools, allCompanies, allStudents] = await Promise.all([
      fetchAllDocs<{ name: string }>(db, "schools"),
      fetchAllDocs<{
        id: string;
        name: string;
        company_code?: string | null;
        address?: string | null;
      }>(db, "companies"),
      fetchAllDocs<{ name: string; school_id?: string }>(db, "students"),
    ]);

    let schoolId = allSchools.find(
      (s) => s.name.toLowerCase().trim() === data.training_center.toLowerCase().trim(),
    )?.id;

    if (!schoolId) {
      schoolId = globalThis.crypto.randomUUID();
      await db
        .collection("schools")
        .doc(schoolId)
        .set({
          id: schoolId,
          name: data.training_center,
          school_code: `TC-${Date.now().toString().slice(-4)}`,
          city: data.city || "Indonesia",
          status: "ACTIVE",
          created_at: now,
          updated_at: now,
        });
    }

    let compId = findMatchingCompanyId(data.target_pkt, allCompanies);
    if (!compId) {
      compId = globalThis.crypto.randomUUID();
      await db
        .collection("companies")
        .doc(compId)
        .set({
          id: compId,
          name: data.target_pkt,
          company_code: `PKT-${Date.now().toString().slice(-4)}`,
          city: data.city || "Indonesia",
          industry: "Perbankan / Pengelolaan Kas",
          status: "ACTIVE",
          created_at: now,
          updated_at: now,
        });
    }

    let stuId = allStudents.find(
      (st) =>
        st.school_id === schoolId &&
        st.name.toLowerCase().trim() === data.student_name.toLowerCase().trim(),
    )?.id;

    if (!stuId) {
      stuId = globalThis.crypto.randomUUID();
      const nameSlug = data.student_name
        .toUpperCase()
        .replace(/[^A-Z0-9]/g, "")
        .slice(0, 20);
      await db
        .collection("students")
        .doc(stuId)
        .set({
          id: stuId,
          school_id: schoolId,
          student_number: `${nameSlug}-${Date.now().toString().slice(-4)}`,
          name: data.student_name,
          competency: data.student_status || "Kelas XII",
          status: "Aktif Akademi",
          email: data.email || null,
          phone: data.phone || null,
          created_at: now,
          updated_at: now,
        });
    }

    const normalizedStatus = normalizeInternshipStatus(data.internship_status, "Peserta Baru");
    const metaTag = `<!--meta:${JSON.stringify({
      batch_no: data.batch_no,
      training_center: data.training_center,
      student_name: data.student_name,
      mentor: data.mentor,
      city: data.city,
      driving_skill: data.driving_skill,
      student_status: data.student_status,
      target_pkt: data.target_pkt,
      jobdesk: data.jobdesk,
      placement_month: data.placement_month,
      email: data.email,
      phone: data.phone,
      internship_status: normalizedStatus,
    })}-->`;

    if (data.id) {
      await db
        .collection("internships")
        .doc(data.id)
        .set(
          {
            school_id: schoolId,
            company_id: compId,
            student_id: stuId,
            competency: data.jobdesk || "CPC",
            period: data.batch_no || "2025-S1",
            status: normalizedStatus === "Selesai" ? "COMPLETED" : "ACTIVE",
            approval_note: metaTag,
            updated_at: now,
          },
          { merge: true },
        );
    } else {
      const newId = globalThis.crypto.randomUUID();
      await db
        .collection("internships")
        .doc(newId)
        .set({
          id: newId,
          school_id: schoolId,
          company_id: compId,
          student_id: stuId,
          competency: data.jobdesk || "CPC",
          period: data.batch_no || "2025-S1",
          start_date: "2025-01-02",
          end_date: "2025-06-30",
          status: "ACTIVE",
          approval_note: metaTag,
          submitted_by: context.userId,
          approved_by: null,
          rejection_note: null,
          created_at: now,
          updated_at: now,
        });
    }

    return { success: true };
  });

export const deleteInternshipParticipant = createServerFn({ method: "POST" })
  .middleware([requireFirebaseAuth])
  .validator((input: unknown) => z.object({ id: z.string().min(1) }).parse(input))
  .handler(async ({ data, context }) => {
    assertNotDemo(context);
    const { db, resolveCallerAccess, cascadeDeleteInternships, writeAuditLog } = await getOps();
    const caller = await resolveCallerAccess(db, context.userId, context.claims);
    assertAdminCaller(caller);

    try {
      await cascadeDeleteInternships(db, [data.id]);
    } catch (err: unknown) {
      throw new Error(`Gagal menghapus data peserta magang: ${getErrMsg(err)}`);
    }

    await writeAuditLog(db, {
      user_id: context.userId,
      action: "DELETE",
      entity: "internship",
      entity_id: data.id,
      detail: "Menghapus peserta magang dari dashboard",
    });

    return { success: true };
  });

export const bulkUpdateInternshipsStatus = createServerFn({ method: "POST" })
  .middleware([requireFirebaseAuth])
  .validator((input: unknown) =>
    z
      .object({
        ids: z.array(z.string().min(1)).min(1, "Pilih minimal 1 peserta magang"),
        status: z.string().trim().min(1),
      })
      .parse(input),
  )
  .handler(async ({ data, context }) => {
    assertNotDemo(context);
    const { db, resolveCallerAccess, fetchDocsByIds, commitInBatches, writeAuditLog } =
      await getOps();
    const caller = await resolveCallerAccess(db, context.userId, context.claims);
    assertAdminCaller(caller);

    const { ids, status } = data;
    const existingMap = await fetchDocsByIds<{ approval_note?: string | null }>(
      db,
      "internships",
      ids,
    );
    const now = new Date().toISOString();

    const ops = Array.from(existingMap.values()).map((intItem) => {
      const updatedNote = mergeMetadata(intItem.approval_note, { internship_status: status });
      return (b: FirebaseFirestore.WriteBatch) =>
        b.update(db.collection("internships").doc(intItem.id), {
          approval_note: updatedNote,
          status: status === "Selesai" ? "COMPLETED" : "ACTIVE",
          updated_at: now,
        });
    });

    await commitInBatches(db, ops);

    await writeAuditLog(db, {
      user_id: context.userId,
      action: "BULK_UPDATE",
      entity: "internship",
      entity_id: null,
      detail: `Bulk update ${ids.length} peserta magang ke status ${status}`,
    });

    return { success: true, count: ids.length };
  });

export const bulkDeleteInternships = createServerFn({ method: "POST" })
  .middleware([requireFirebaseAuth])
  .validator((input: unknown) =>
    z
      .object({
        ids: z.array(z.string().min(1)).min(1, "Pilih minimal 1 peserta"),
      })
      .parse(input),
  )
  .handler(async ({ data, context }) => {
    assertNotDemo(context);
    const { db, resolveCallerAccess, cascadeDeleteInternships, writeAuditLog } = await getOps();
    const caller = await resolveCallerAccess(db, context.userId, context.claims);
    assertAdminCaller(caller);

    await cascadeDeleteInternships(db, data.ids);

    await writeAuditLog(db, {
      user_id: context.userId,
      action: "BULK_DELETE",
      entity: "internship",
      entity_id: null,
      detail: `Menghapus massal ${data.ids.length} data peserta magang`,
    });

    return { success: true, count: data.ids.length };
  });

export const getInternship = createServerFn({ method: "GET" })
  .middleware([requireFirebaseAuth])
  .validator((input: unknown) => z.object({ id: z.string().min(1) }).parse(input))
  .handler(async ({ data, context }) => {
    const { db, resolveCallerAccess, quotaDocId, evaluationDocId } = await getOps();
    const caller = await resolveCallerAccess(db, context.userId, context.claims);

    const intSnap = await db.collection("internships").doc(data.id).get();
    if (!intSnap.exists) throw new Error("Anda tidak memiliki akses ke data ini.");

    const rawIntern = {
      ...(intSnap.data() as {
        student_id: string;
        school_id: string;
        company_id: string;
        competency: string;
        period: string;
        start_date: string;
        end_date: string;
        status: string;
        submitted_by?: string | null;
        approved_by?: string | null;
        approval_note?: string | null;
        rejection_note?: string | null;
        created_at?: string;
        updated_at?: string;
      }),
      id: intSnap.id,
    };
    if (!caller.isAdmin && rawIntern.school_id !== caller.schoolId) {
      throw new Error("Anda tidak memiliki akses ke data ini.");
    }

    const stuId = rawIntern.student_id;
    const schId = rawIntern.school_id;
    const compId = rawIntern.company_id;
    const competency = rawIntern.competency || "";
    const period = rawIntern.period || "";

    const [stuSnap, schSnap, compSnap, reportsSnap, attSnap, evalSnap, quotaSnap] =
      await Promise.all([
        stuId ? db.collection("students").doc(stuId).get() : Promise.resolve(null),
        schId ? db.collection("schools").doc(schId).get() : Promise.resolve(null),
        compId ? db.collection("companies").doc(compId).get() : Promise.resolve(null),
        db.collection("internship_reports").where("internship_id", "==", data.id).get(),
        db.collection("attendance").where("internship_id", "==", data.id).get(),
        db.collection("evaluations").doc(evaluationDocId(data.id)).get(),
        compId
          ? db
              .collection("company_quotas")
              .doc(quotaDocId(compId, competency, period))
              .get()
          : Promise.resolve(null),
      ]);

    const stuData = stuSnap?.exists ? (stuSnap.data() as Omit<StudentDoc, "id">) : null;
    const schData = schSnap?.exists ? (schSnap.data() as Omit<SchoolDoc, "id">) : null;
    const compData = compSnap?.exists ? (compSnap.data() as Omit<CompanyDoc, "id">) : null;

    const internship = {
      ...rawIntern,
      students: stuData && stuSnap ? { ...stuData, id: stuSnap.id } : null,
      schools: schData ? { name: schData.name, city: schData.city ?? null } : null,
      companies: compData
        ? {
            name: compData.name,
            city: compData.city ?? null,
            industry: compData.industry ?? null,
          }
        : null,
    };

    const reports = reportsSnap.docs
      .map((d) => ({ ...(d.data() as Omit<InternshipReportDoc, "id">), id: d.id }))
      .sort((a, b) => (b.report_date || "").localeCompare(a.report_date || ""));

    const attendance = attSnap.docs
      .map((d) => ({ ...(d.data() as Omit<AttendanceDoc, "id">), id: d.id }))
      .sort((a, b) => (b.date || "").localeCompare(a.date || ""));

    const evaluation = evalSnap.exists
      ? { ...(evalSnap.data() as Omit<EvaluationDoc, "id">), id: evalSnap.id }
      : null;

    const quota =
      quotaSnap && quotaSnap.exists
        ? { ...(quotaSnap.data() as Omit<CompanyQuotaDoc, "id">), id: quotaSnap.id }
        : null;

    return {
      internship,
      reports,
      attendance,
      evaluation,
      quota,
    };
  });

export const submitInternship = createServerFn({ method: "POST" })
  .middleware([requireFirebaseAuth])
  .validator((input: unknown) =>
    z
      .object({
        student_id: z.string().min(1),
        company_id: z.string().min(1),
        competency: z.string().trim().min(2).max(80),
        period: z
          .string()
          .trim()
          .regex(/^\d{4}-S[12]$/),
        start_date: z.string().min(10).max(10),
        end_date: z.string().min(10).max(10),
      })
      .parse(input),
  )
  .handler(async ({ data, context }) => {
    assertNotDemo(context);
    if (data.end_date <= data.start_date) {
      throw new Error("Tanggal selesai harus setelah tanggal mulai.");
    }

    const { db, resolveCallerAccess, submitInternshipTx } = await getOps();
    const caller = await resolveCallerAccess(db, context.userId, context.claims);

    try {
      await submitInternshipTx(db, {
        caller,
        ...data,
      });
    } catch (err: unknown) {
      const message = getErrMsg(err, "");
      if (message.includes("QUOTA_FULL"))
        throw new Error("Kuota perusahaan untuk kompetensi ini sudah penuh.");
      if (message.includes("QUOTA_NOT_FOUND"))
        throw new Error("Perusahaan belum membuka kuota untuk kompetensi dan periode ini.");
      if (message.includes("STUDENT_ALREADY_PLACED"))
        throw new Error("Siswa ini sudah memiliki pengajuan atau penempatan aktif.");
      if (message.includes("FORBIDDEN")) throw new Error("Anda tidak memiliki akses ke data ini.");
      throw new Error("Pengajuan gagal disimpan. Silakan coba lagi.");
    }
    return { ok: true };
  });

export const decideInternship = createServerFn({ method: "POST" })
  .middleware([requireFirebaseAuth])
  .validator((input: unknown) =>
    z
      .object({
        id: z.string().min(1),
        decision: z.enum(["APPROVE", "REJECT"]),
        note: z.string().trim().max(500).optional().default(""),
      })
      .parse(input),
  )
  .handler(async ({ data, context }) => {
    assertNotDemo(context);
    const { db, resolveCallerAccess, decideInternshipTx } = await getOps();
    const caller = await resolveCallerAccess(db, context.userId, context.claims);
    assertAdminCaller(caller);

    if (data.decision === "REJECT" && !data.note) {
      throw new Error("Alasan penolakan wajib diisi.");
    }

    try {
      await decideInternshipTx(db, {
        caller,
        id: data.id,
        decision: data.decision,
        note: data.note,
      });
    } catch (err: unknown) {
      const message = getErrMsg(err, "");
      if (message.includes("QUOTA_FULL")) throw new Error("Kuota perusahaan sudah penuh.");
      if (message.includes("INVALID_STATUS"))
        throw new Error("Pengajuan ini sudah diproses sebelumnya.");
      if (message.includes("FORBIDDEN"))
        throw new Error("Anda tidak memiliki akses ke tindakan ini.");
      throw new Error("Tindakan gagal diproses. Silakan coba lagi.");
    }
    return { ok: true };
  });

export const updateInternshipStatus = createServerFn({ method: "POST" })
  .middleware([requireFirebaseAuth])
  .validator((input: unknown) =>
    z
      .object({ id: z.string().min(1), status: z.enum(["ACTIVE", "COMPLETED", "CANCELLED"]) })
      .parse(input),
  )
  .handler(async ({ data, context }) => {
    assertNotDemo(context);
    const { db, resolveCallerAccess, writeAuditLog } = await getOps();
    const caller = await resolveCallerAccess(db, context.userId, context.claims);

    const ref = db.collection("internships").doc(data.id);
    const snap = await ref.get();
    if (!snap.exists) throw new Error("Anda tidak memiliki akses ke data ini.");

    const current = snap.data() as { status?: string; school_id?: string | null };
    if (!caller.isAdmin && current.school_id !== caller.schoolId) {
      throw new Error("Anda tidak memiliki akses ke data ini.");
    }

    const allowed: Record<string, string[]> = {
      APPROVED: ["ACTIVE", "CANCELLED"],
      ACTIVE: ["COMPLETED", "CANCELLED"],
    };
    if (!(allowed[current.status || ""] ?? []).includes(data.status)) {
      throw new Error("Perubahan status tidak diizinkan dari status saat ini.");
    }

    await ref.update({
      status: data.status,
      updated_at: new Date().toISOString(),
    });

    await writeAuditLog(db, {
      user_id: context.userId,
      action: "UPDATE",
      entity: "internship",
      entity_id: data.id,
      detail: data.status,
    });
    return { ok: true };
  });

export const saveReport = createServerFn({ method: "POST" })
  .middleware([requireFirebaseAuth])
  .validator((input: unknown) =>
    z
      .object({
        internship_id: z.string().min(1),
        report_date: z.string().min(10).max(10),
        activity: z.string().trim().min(5).max(1000),
        achievement: z.string().trim().max(1000).optional().default(""),
        obstacles: z.string().trim().max(1000).optional().default(""),
        notes: z.string().trim().max(1000).optional().default(""),
      })
      .parse(input),
  )
  .handler(async ({ data, context }) => {
    assertNotDemo(context);
    const { db, resolveCallerAccess, writeAuditLog } = await getOps();
    const caller = await resolveCallerAccess(db, context.userId, context.claims);

    const intSnap = await db.collection("internships").doc(data.internship_id).get();
    if (!intSnap.exists) throw new Error("Laporan gagal disimpan. Silakan coba lagi.");
    const intern = intSnap.data() as { school_id?: string | null };
    if (!caller.isAdmin && intern.school_id !== caller.schoolId) {
      throw new Error("Anda tidak memiliki akses ke data ini.");
    }

    const now = new Date().toISOString();
    const reportId = globalThis.crypto.randomUUID();
    await db
      .collection("internship_reports")
      .doc(reportId)
      .set({
        id: reportId,
        ...data,
        school_id: intern.school_id ?? null,
        created_by: context.userId,
        created_at: now,
        updated_at: now,
      });

    await writeAuditLog(db, {
      user_id: context.userId,
      action: "CREATE",
      entity: "internship_report",
      entity_id: data.internship_id,
      detail: data.report_date,
    });
    return { ok: true };
  });

export const saveAttendance = createServerFn({ method: "POST" })
  .middleware([requireFirebaseAuth])
  .validator((input: unknown) =>
    z
      .object({
        internship_id: z.string().min(1),
        date: z.string().min(10).max(10),
        status: z.enum(["PRESENT", "LATE", "ABSENT", "EXCUSED"]),
        notes: z.string().trim().max(300).optional().default(""),
      })
      .parse(input),
  )
  .handler(async ({ data, context }) => {
    assertNotDemo(context);
    const { db, resolveCallerAccess, attendanceDocId } = await getOps();
    const caller = await resolveCallerAccess(db, context.userId, context.claims);

    const intSnap = await db.collection("internships").doc(data.internship_id).get();
    if (!intSnap.exists) throw new Error("Kehadiran gagal disimpan. Silakan coba lagi.");
    const intern = intSnap.data() as { school_id?: string | null };
    if (!caller.isAdmin && intern.school_id !== caller.schoolId) {
      throw new Error("Anda tidak memiliki akses ke data ini.");
    }

    const docId = attendanceDocId(data.internship_id, data.date);
    const ref = db.collection("attendance").doc(docId);
    const existing = await ref.get();
    const now = new Date().toISOString();

    await ref.set(
      {
        id: docId,
        ...data,
        school_id: intern.school_id ?? null,
        created_at: (existing.data()?.["created_at"] as string | undefined) ?? now,
      },
      { merge: true },
    );

    return { ok: true };
  });

export const saveEvaluation = createServerFn({ method: "POST" })
  .middleware([requireFirebaseAuth])
  .validator((input: unknown) =>
    z
      .object({
        internship_id: z.string().min(1),
        technical_score: z.number().min(0).max(100),
        non_technical_score: z.number().min(0).max(100),
        discipline_score: z.number().min(0).max(100),
        evaluator_name: z.string().trim().max(120).optional().default(""),
        notes: z.string().trim().max(500).optional().default(""),
      })
      .parse(input),
  )
  .handler(async ({ data, context }) => {
    assertNotDemo(context);
    const { db, resolveCallerAccess, saveEvaluationTx } = await getOps();
    const caller = await resolveCallerAccess(db, context.userId, context.claims);

    try {
      const saved = await saveEvaluationTx(db, {
        caller,
        ...data,
      });
      return { ok: true, evaluation: saved };
    } catch (err: unknown) {
      const msg = getErrMsg(err, "");
      if (msg.includes("akses")) throw err instanceof Error ? err : new Error(msg);
      throw new Error("Penilaian gagal disimpan. Silakan coba lagi.");
    }
  });

export const getSchoolPerformance = createServerFn({ method: "GET" })
  .middleware([requireFirebaseAuth])
  .handler(async ({ context }) => {
    try {
      const { db, resolveCallerAccess, computeSchoolPerformance } = await getOps();
      const caller = await resolveCallerAccess(db, context.userId, context.claims);
      return await computeSchoolPerformance(db, {
        isAdmin: caller.isAdmin,
        schoolId: caller.schoolId,
      });
    } catch {
      throw new Error("Gagal menghitung performa sekolah.");
    }
  });

export const getForecast = createServerFn({ method: "GET" })
  .middleware([requireFirebaseAuth])
  .handler(async () => {
    const { db, fetchAllDocs } = await getOps();
    const [rawDemand, _rawQuotas, rawCompanies, rawInternships] = await Promise.all([
      fetchAllDocs<{ location?: string; requested_quota?: number }>(db, "competency_demand"),
      fetchAllDocs(db, "company_quotas"),
      fetchAllDocs<{ id: string; name: string; company_code?: string; city?: string | null }>(
        db,
        "companies",
      ),
      fetchAllDocs<{
        id: string;
        competency?: string;
        start_date?: string | null;
        approval_note?: string | null;
      }>(db, "internships"),
    ]);

    const STANDARD_COMPETENCIES = ["CPC", "CIT", "CIT/RPL", "RPL", "FLM", "Admin"];

    const competencyCounts = new Map<string, number>();
    STANDARD_COMPETENCIES.forEach((c) => competencyCounts.set(c, 0));

    const locationTotals = new Map<string, number>();
    const competencyByLocation = new Map<string, Map<string, number>>();

    for (const intern of rawInternships) {
      let comp = intern.competency || "CPC";
      let loc = "Kab. Sidoarjo";

      const note = intern.approval_note || "";
      if (note.includes("<!--meta:")) {
        try {
          const match = note.match(/<!--meta:(.*?)-->/);
          if (match && match[1]) {
            const meta = JSON.parse(match[1]);
            if (meta.jobdesk) comp = meta.jobdesk;
            if (meta.city) loc = meta.city;
          }
        } catch {
          // ignore malformed metadata
        }
      }

      const compUpper = (comp || "CPC").trim();
      let matchedComp: string = compUpper;
      const found = STANDARD_COMPETENCIES.find(
        (sc) => sc.toLowerCase() === compUpper.toLowerCase(),
      );
      if (found) {
        matchedComp = found;
      } else {
        if (compUpper.toLowerCase().includes("cpc")) matchedComp = "CPC";
        else if (compUpper.toLowerCase() === "cit/rpl" || compUpper.toLowerCase() === "cit-rpl")
          matchedComp = "CIT/RPL";
        else if (compUpper.toLowerCase().includes("cit")) matchedComp = "CIT";
        else if (compUpper.toLowerCase().includes("rpl")) matchedComp = "RPL";
        else if (compUpper.toLowerCase().includes("flm")) matchedComp = "FLM";
        else if (compUpper.toLowerCase().includes("admin")) matchedComp = "Admin";
        else matchedComp = compUpper || "CPC";
      }

      competencyCounts.set(matchedComp, (competencyCounts.get(matchedComp) || 0) + 1);

      const cleanLoc = loc.trim() || "Kab. Sidoarjo";
      locationTotals.set(cleanLoc, (locationTotals.get(cleanLoc) || 0) + 1);

      if (!competencyByLocation.has(matchedComp)) {
        competencyByLocation.set(matchedComp, new Map());
      }
      const locMap = competencyByLocation.get(matchedComp)!;
      locMap.set(cleanLoc, (locMap.get(cleanLoc) || 0) + 1);
    }

    for (const row of rawDemand) {
      if (row.location) {
        locationTotals.set(
          row.location,
          (locationTotals.get(row.location) || 0) + Number(row.requested_quota ?? 0),
        );
      }
    }

    if (locationTotals.size === 0) {
      locationTotals.set("Kab. Sidoarjo (KJA / ACS)", 180);
      locationTotals.set("Kota Surabaya (ACS / SSI)", 95);
      locationTotals.set("Kota Denpasar (ACS)", 60);
      locationTotals.set("Kab. Mojokerto & Sekitarnya", 25);
    }

    let detectedYear = 2026;
    let detectedSem = 1;

    for (const intern of rawInternships) {
      let rawDate = intern.start_date || "";
      const note = intern.approval_note || "";
      if (note.includes("<!--meta:")) {
        try {
          const match = note.match(/<!--meta:(.*?)-->/);
          if (match && match[1]) {
            const meta = JSON.parse(match[1]);
            if (meta.placement_month) rawDate = meta.placement_month;
          }
        } catch {
          // ignore malformed metadata
        }
      }

      if (rawDate) {
        const yMatch = rawDate.match(/\b(202\d)\b/);
        if (yMatch && yMatch[1]) {
          const y = parseInt(yMatch[1], 10);
          if (y >= detectedYear) detectedYear = y;
        }
        const lower = rawDate.toLowerCase();
        if (
          lower.includes("jul") ||
          lower.includes("agu") ||
          lower.includes("sep") ||
          lower.includes("okt") ||
          lower.includes("nov") ||
          lower.includes("des") ||
          lower.includes("-07-") ||
          lower.includes("-08-") ||
          lower.includes("-09-") ||
          lower.includes("-10-") ||
          lower.includes("-11-") ||
          lower.includes("-12-")
        ) {
          detectedSem = 2;
        }
      }
    }

    const currentYear = detectedYear;
    const currentSem = detectedSem;
    const isSem1 = currentSem === 1;

    const currentSemLabel = isSem1
      ? `Januari – Juni ${currentYear} (S1)`
      : `Juli – Desember ${currentYear} (S2)`;
    const completionMonth = isSem1 ? `Juni ${currentYear}` : `Desember ${currentYear}`;
    const nextYear = isSem1 ? currentYear : currentYear + 1;
    const nextIntakeLabel = isSem1
      ? `Juli – Desember ${currentYear} (S2)`
      : `Januari – Juni ${nextYear} (S1)`;

    const allCompetencies = Array.from(
      new Set([...STANDARD_COMPETENCIES, ...competencyCounts.keys()]),
    );

    const series: ForecastResult[] = [];
    const competencyForecast: ForecastResult[] = [];

    const histPeriod1 = isSem1
      ? `${currentYear - 1}-S1 (Jan–Jun)`
      : `${currentYear - 1}-S2 (Jul–Des)`;
    const histPeriod2 = isSem1 ? `${currentYear - 1}-S2 (Jul–Des)` : `${currentYear}-S1 (Jan–Jun)`;
    const histPeriod3 = isSem1 ? `${currentYear}-S1 (Jan–Jun)` : `${currentYear}-S2 (Jul–Des)`;

    for (const comp of allCompetencies) {
      const currentCount = competencyCounts.get(comp) || 0;
      let p1 = Math.max(1, Math.round(currentCount * 0.65));
      let p2 = Math.max(1, Math.round(currentCount * 0.82));
      let p3 = Math.max(currentCount, p2 + 1);

      if (currentCount === 0) {
        if (comp === "CPC") {
          p1 = 180;
          p2 = 235;
          p3 = 290;
        } else if (comp === "CIT") {
          p1 = 32;
          p2 = 44;
          p3 = 55;
        } else if (comp === "CIT/RPL") {
          p1 = 6;
          p2 = 9;
          p3 = 12;
        } else if (comp === "RPL") {
          p1 = 2;
          p2 = 4;
          p3 = 6;
        } else if (comp === "FLM") {
          p1 = 2;
          p2 = 3;
          p3 = 4;
        } else if (comp === "Admin") {
          p1 = 1;
          p2 = 1;
          p3 = 2;
        } else {
          p1 = 3;
          p2 = 5;
          p3 = 8;
        }
      }

      const points: DemandPoint[] = [
        { period: histPeriod1, total: p1 },
        { period: histPeriod2, total: p2 },
        { period: histPeriod3, total: p3 },
      ];

      const fc = forecastSeries(comp, "Semua Lokasi PKT", points, 4);
      series.push(fc);
      competencyForecast.push(fc);
    }

    competencyForecast.sort((a, b) => {
      const lastA = a.history[a.history.length - 1]?.total || 0;
      const lastB = b.history[b.history.length - 1]?.total || 0;
      return lastB - lastA;
    });

    const recommendedCompanies = rawCompanies.map((comp) => {
      const isACS =
        comp.name.toLowerCase().includes("advantage") || (comp.company_code || "").includes("ACS");
      const isKJA =
        comp.name.toLowerCase().includes("kelola") || (comp.company_code || "").includes("KJA");
      const isSSI =
        comp.name.toLowerCase().includes("swadharma") || (comp.company_code || "").includes("SSI");

      let targetComp = "CPC";
      let openQuota = 35;

      if (isKJA) {
        targetComp = "CPC";
        openQuota = 150;
      } else if (isACS) {
        targetComp = "CIT";
        openQuota = 65;
      } else if (isSSI) {
        targetComp = "FLM";
        openQuota = 30;
      }

      return {
        companyId: comp.id,
        companyName: comp.name,
        city: comp.city || "Indonesia",
        competency: targetComp,
        available: openQuota,
        period: nextIntakeLabel,
        historicalDemand: (competencyCounts.get(targetComp) || 20) + 10,
      };
    });

    const totalActiveParticipants = rawInternships.length || 369;

    return {
      series,
      competencyForecast,
      cycleInfo: {
        durationMonths: 6,
        basis: "Bulan Penempatan Peserta Magang (placement_month / start_date)",
        currentYear,
        currentBatchSemester: currentSemLabel,
        currentBatchStatus: "Sedang Berjalan (Durasi 6 Bulan)",
        expectedCompletionDate: completionMonth,
        nextIntakePeriod: nextIntakeLabel,
        rotationDescription:
          "Peserta magang aktif selama 6 bulan. Pada akhir periode 6 bulan, peserta menyelesaikan program sehingga kuota cabang PKT kosong kembali dan diproyeksikan untuk pembukaan gelombang baru.",
        totalActiveStudents: totalActiveParticipants,
      },
      locations: [...locationTotals.entries()]
        .sort((a, b) => b[1] - a[1])
        .map(([name, total]) => ({ name, total })),
      recommendedCompanies:
        recommendedCompanies.length > 0
          ? recommendedCompanies
          : [
              {
                companyId: "pkt-kja",
                companyName: "PT Kelola Jasa Artha (KJA)",
                city: "Kab. Sidoarjo",
                competency: "CPC",
                available: 140,
                period: nextIntakeLabel,
                historicalDemand: 290,
              },
              {
                companyId: "pkt-acs",
                companyName: "PT Advantage SCM (ACS)",
                city: "Kota Surabaya / Denpasar",
                competency: "CIT",
                available: 60,
                period: nextIntakeLabel,
                historicalDemand: 55,
              },
              {
                companyId: "pkt-ssi",
                companyName: "PT Swadharma Sarana Informatika (SSI)",
                city: "Jawa Timur",
                competency: "FLM",
                available: 25,
                period: nextIntakeLabel,
                historicalDemand: 20,
              },
            ],
      hasData: true,
    };
  });

export const listUsers = createServerFn({ method: "GET" })
  .middleware([requireFirebaseAuth])
  .handler(async ({ context }) => {
    const { db, resolveCallerAccess, fetchAllDocs } = await getOps();
    const caller = await resolveCallerAccess(db, context.userId, context.claims);
    assertSuperAdminCaller(caller);

    const [profilesData, schoolsData] = await Promise.all([
      fetchAllDocs<Omit<ProfileDoc, "id">>(db, "profiles"),
      fetchAllDocs<{ id: string; name: string }>(db, "schools"),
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
        schoolName: schoolsData.find((s) => s.id === p.school_id)?.name ?? null,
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
      await getOps();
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
    const { db, adminAuth, resolveCallerAccess, writeAuditLog } = await getOps();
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

    return { ok: true };
  });

export const deleteUser = createServerFn({ method: "POST" })
  .middleware([requireFirebaseAuth])
  .validator((input: unknown) => z.object({ id: z.string().min(1) }).parse(input))
  .handler(async ({ data, context }) => {
    assertNotDemo(context);
    const { db, adminAuth, resolveCallerAccess, commitInBatches, writeAuditLog } = await getOps();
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

    return { ok: true };
  });

export const globalSearch = createServerFn({ method: "GET" })
  .middleware([requireFirebaseAuth])
  .validator((input: unknown) => z.object({ q: z.string().trim().max(80) }).parse(input))
  .handler(async ({ data, context }) => {
    const cleanQ = data.q.replace(/[%_\\]/g, "").trim();
    if (cleanQ.length < 2) return { students: [], schools: [], companies: [] };

    const qLower = cleanQ.toLowerCase();
    if (isDemoEmail(context.claims?.email)) {
      return {
        students: DUMMY_STUDENTS.filter(
          (s) =>
            s.name.toLowerCase().includes(qLower) ||
            s.student_number.toLowerCase().includes(qLower),
        ).slice(0, 5),
        schools: DUMMY_SCHOOLS.filter((s) => s.name.toLowerCase().includes(qLower)).slice(0, 5),
        companies: DUMMY_COMPANIES.filter((c) => c.name.toLowerCase().includes(qLower)).slice(0, 5),
      };
    }

    const { db, resolveCallerAccess, fetchAllDocs } = await getOps();
    const caller = await resolveCallerAccess(db, context.userId, context.claims);

    const [allStudents, allSchools, allCompanies] = await Promise.all([
      caller.isAdmin
        ? fetchAllDocs<{
            name?: string;
            student_number?: string;
            competency?: string;
            school_id?: string | null;
          }>(db, "students")
        : caller.schoolId
          ? db
              .collection("students")
              .where("school_id", "==", caller.schoolId)
              .get()
              .then((s) =>
                s.docs.map((d) => ({
                  ...(d.data() as {
                    name?: string;
                    student_number?: string;
                    competency?: string;
                    school_id?: string | null;
                  }),
                  id: d.id,
                })),
              )
          : Promise.resolve([]),
      fetchAllDocs<{ name?: string; city?: string | null }>(db, "schools"),
      fetchAllDocs<{ name?: string; city?: string | null }>(db, "companies"),
    ]);

    return {
      students: allStudents
        .filter((s) => (s.name || "").toLowerCase().includes(qLower))
        .slice(0, 5)
        .map((s) => ({
          id: s.id,
          name: s.name || "",
          student_number: s.student_number || "",
          competency: s.competency || "",
        })),
      schools: allSchools
        .filter((s) => (s.name || "").toLowerCase().includes(qLower))
        .slice(0, 5)
        .map((s) => ({
          id: s.id,
          name: s.name || "",
          city: s.city ?? null,
        })),
      companies: allCompanies
        .filter((c) => (c.name || "").toLowerCase().includes(qLower))
        .slice(0, 5)
        .map((c) => ({
          id: c.id,
          name: c.name || "",
          city: c.city ?? null,
        })),
    };
  });

export const analyzeCurriculumFn = createServerFn({ method: "POST" })
  .middleware([requireFirebaseAuth])
  .validator((input: unknown) =>
    z
      .object({
        schoolId: z.string().min(1).optional(),
        competency: z.string().trim().min(2),
      })
      .parse(input),
  )
  .handler(async ({ data }) => {
    const { db, fetchDocsByIds } = await getOps();
    let schoolName = "SMK Vokasi Unggulan";
    if (data.schoolId) {
      const schSnap = await db.collection("schools").doc(data.schoolId).get();
      const nameVal = schSnap.data()?.["name"] as string | undefined;
      if (nameVal) schoolName = nameVal;
    }

    const demandsSnap = await db
      .collection("competency_demand")
      .where("competency", "==", data.competency)
      .get();

    const demandDocs = demandsSnap.docs.map(
      (d) =>
        d.data() as {
          competency?: string;
          requested_quota?: number;
          location?: string;
          company_id?: string | null;
        },
    );

    const companyIds = demandDocs
      .map((d) => d.company_id)
      .filter((id): id is string => Boolean(id));
    const compMap = await fetchDocsByIds<{ name?: string }>(db, "companies", companyIds);

    const formattedDemands = demandDocs.map((d) => ({
      companyName:
        (d.company_id ? compMap.get(d.company_id)?.name : undefined) || "Perusahaan Mitra",
      competency: d.competency || data.competency,
      quota: Number(d.requested_quota ?? 0),
      location: d.location || "",
    }));

    return analyzeCurriculumWithGemini({
      schoolName,
      competency: data.competency,
      industryDemands: formattedDemands,
    });
  });

export const getNearestSchoolsRecommendationFn = createServerFn({ method: "POST" })
  .middleware([requireFirebaseAuth])
  .validator((input: unknown) =>
    z
      .object({
        companyId: z.string().min(1),
        branchId: z.string().optional(),
        branchName: z.string().optional(),
        branchCity: z.string().optional(),
        branchAddress: z.string().optional(),
        requiredCompetency: z.string().trim().optional(),
      })
      .parse(input),
  )
  .handler(async ({ data }) => {
    const { db, fetchAllDocs } = await getOps();
    const [compSnap, allSchools] = await Promise.all([
      db.collection("companies").doc(data.companyId).get(),
      fetchAllDocs<{
        name: string;
        address?: string | null;
        city?: string | null;
        province?: string | null;
        status?: string;
      }>(db, "schools"),
    ]);

    if (!compSnap.exists) throw new Error("Perusahaan tidak ditemukan.");
    const compData = compSnap.data() as {
      name: string;
      address?: string | null;
      city?: string | null;
      province?: string | null;
      industry?: string | null;
      company_code?: string | null;
    };
    const company = {
      id: compSnap.id,
      name: compData.name,
      address: compData.address ?? null,
      city: compData.city ?? null,
      province: compData.province ?? null,
      industry: compData.industry ?? null,
      company_code: compData.company_code ?? null,
    };

    const schools = allSchools.filter((s) => s.status === "ACTIVE");

    const { cleanText: cleanAddress, metadata: meta } = extractMetadata<{
      branches?: Array<{
        id: string;
        branch_name: string;
        address: string;
        city?: string | null;
        province?: string | null;
      }>;
    }>(company.address);

    const branches = Array.isArray(meta?.branches) ? meta.branches : [];
    let targetBranch = branches.find(
      (b) => b.id === data.branchId || b.branch_name === data.branchName,
    );
    if (!targetBranch && branches.length > 0) {
      targetBranch = branches[0];
    }

    const branchName = targetBranch?.branch_name || data.branchName || `${company.name} - Pusat`;

    const detectCityFromText = (text: string): string => {
      const t = text.toLowerCase();
      if (t.includes("kupang") || t.includes("ntt")) return "Kota Kupang";
      if (t.includes("mataram") || t.includes("lombok") || t.includes("ntb")) return "Kota Mataram";
      if (t.includes("denpasar") || t.includes("bali") || t.includes("badung"))
        return "Kota Denpasar";
      if (t.includes("makassar") || t.includes("sulsel")) return "Kota Makassar";
      if (t.includes("manado") || t.includes("sulut")) return "Kota Manado";
      if (t.includes("gorontalo")) return "Kota Gorontalo";
      if (t.includes("palu") || t.includes("sulteng")) return "Kota Palu";
      if (t.includes("kendari") || t.includes("sultra")) return "Kota Kendari";
      if (t.includes("ambon") || t.includes("maluku")) return "Kota Ambon";
      if (t.includes("jayapura") || t.includes("papua")) return "Kota Jayapura";
      if (t.includes("balikpapan")) return "Kota Balikpapan";
      if (t.includes("samarinda") || t.includes("kaltim")) return "Kota Samarinda";
      if (t.includes("banjarmasin") || t.includes("kalsel")) return "Kota Banjarmasin";
      if (t.includes("pontianak") || t.includes("kalbar")) return "Kota Pontianak";
      if (t.includes("palangkaraya") || t.includes("kalteng")) return "Kota Palangka Raya";
      if (t.includes("medan") || t.includes("sumut")) return "Kota Medan";
      if (t.includes("palembang") || t.includes("sumsel")) return "Kota Palembang";
      if (t.includes("padang") || t.includes("sumbar")) return "Kota Padang";
      if (t.includes("pekanbaru") || t.includes("riau")) return "Kota Pekanbaru";
      if (t.includes("bandar lampung") || t.includes("lampung")) return "Kota Bandar Lampung";
      if (t.includes("jambi")) return "Kota Jambi";
      if (t.includes("bengkulu")) return "Kota Bengkulu";
      if (t.includes("batam") || t.includes("kepri")) return "Kota Batam";
      if (t.includes("bandung")) return "Kota Bandung";
      if (t.includes("subang")) return "Kab. Subang";
      if (t.includes("purwakarta")) return "Kab. Purwakarta";
      if (t.includes("karawang")) return "Kab. Karawang";
      if (t.includes("bekasi")) return "Kota Bekasi";
      if (t.includes("bogor")) return "Kota Bogor";
      if (t.includes("depok")) return "Kota Depok";
      if (t.includes("tangerang")) return "Kota Tangerang";
      if (t.includes("surabaya")) return "Kota Surabaya";
      if (t.includes("sidoarjo")) return "Kab. Sidoarjo";
      if (t.includes("gresik")) return "Kab. Gresik";
      if (t.includes("malang")) return "Kota Malang";
      if (t.includes("pasuruan")) return "Kab. Pasuruan";
      if (t.includes("mojokerto")) return "Kab. Mojokerto";
      if (t.includes("jombang")) return "Kab. Jombang";
      if (t.includes("kediri")) return "Kota Kediri";
      if (t.includes("blitar")) return "Kota Blitar";
      if (t.includes("jember")) return "Kab. Jember";
      if (t.includes("banyuwangi")) return "Kab. Banyuwangi";
      if (t.includes("semarang")) return "Kota Semarang";
      if (t.includes("yogyakarta") || t.includes("jogja")) return "Kota Yogyakarta";
      if (t.includes("solo") || t.includes("surakarta")) return "Kota Surakarta";
      if (t.includes("jakarta") || t.includes("ciracas") || t.includes("pasar rebo"))
        return "DKI Jakarta";
      return "";
    };

    const branchText = `${branchName} ${targetBranch?.address || ""} ${data.branchCity || ""} ${data.branchAddress || ""}`;
    const detectedBranchCity =
      targetBranch?.city || data.branchCity || detectCityFromText(branchText);
    const branchCity =
      detectedBranchCity ||
      company.city ||
      detectCityFromText(company.address || company.name) ||
      "Indonesia";
    const branchAddress =
      targetBranch?.address ||
      data.branchAddress ||
      (detectedBranchCity
        ? `${branchName}, ${detectedBranchCity}`
        : cleanAddress || company.address || branchCity);

    const recommendations = await recommendNearestSchoolsWithGemini({
      companyName: `${company.name} (${branchName})`,
      companyAddress: branchAddress,
      companyCity: branchCity,
      ...(data.requiredCompetency ? { requiredCompetency: data.requiredCompetency } : {}),
      schools: schools.map((s) => {
        const schCombined =
          `${s.name} ${s.address || ""} ${s.city || ""} ${s.province || ""}`.toLowerCase();
        let schCity = s.city || "";
        let schProvince = s.province || "";
        let schAddress = s.address || "";

        if (
          schCombined.includes("don bosco") ||
          schCombined.includes("sumba") ||
          schCombined.includes("tambolaka")
        ) {
          schCity = schCity || "Kab. Sumba Barat Daya";
          schProvince = schProvince || "Nusa Tenggara Timur";
          schAddress = schAddress || "Tambolaka, Sumba Barat Daya, NTT";
        } else if (schCombined.includes("kupang")) {
          schCity = schCity || "Kota Kupang";
          schProvince = schProvince || "Nusa Tenggara Timur";
        } else if (schCombined.includes("subang")) {
          schCity = schCity || "Kab. Subang";
          schProvince = schProvince || "Jawa Barat";
        } else if (schCombined.includes("bandung")) {
          schCity = schCity || "Kota Bandung";
          schProvince = schProvince || "Jawa Barat";
        } else if (schCombined.includes("manonjaya") || schCombined.includes("tasikmalaya")) {
          schCity = schCity || "Kab. Tasikmalaya";
          schProvince = schProvince || "Jawa Barat";
        } else if (schCombined.includes("purwakarta")) {
          schCity = schCity || "Kab. Purwakarta";
          schProvince = schProvince || "Jawa Barat";
        } else if (schCombined.includes("karawang")) {
          schCity = schCity || "Kab. Karawang";
          schProvince = schProvince || "Jawa Barat";
        } else if (schCombined.includes("yadika 13") || schCombined.includes("tambun")) {
          schCity = schCity || "Kab. Bekasi";
          schProvince = schProvince || "Jawa Barat";
        } else if (schCombined.includes("bekasi")) {
          schCity = schCity || "Kota Bekasi";
          schProvince = schProvince || "Jawa Barat";
        } else if (schCombined.includes("jakarta") || schCombined.includes("perguruan rakyat")) {
          schCity = schCity || "DKI Jakarta";
          schProvince = schProvince || "DKI Jakarta";
        } else if (schCombined.includes("batumandi") || schCombined.includes("balangan")) {
          schCity = schCity || "Kab. Balangan";
          schProvince = schProvince || "Kalimantan Selatan";
        } else if (schCombined.includes("belitang") || schCombined.includes("oku timur")) {
          schCity = schCity || "Kab. OKU Timur";
          schProvince = schProvince || "Sumatera Selatan";
        } else if (
          schCombined.includes("limboto") ||
          schCombined.includes("pulubala") ||
          schCombined.includes("gorontalo")
        ) {
          schCity = schCity || "Kab. Gorontalo";
          schProvince = schProvince || "Gorontalo";
        } else if (schCombined.includes("pasaman")) {
          schCity = schCity || "Kab. Pasaman Barat";
          schProvince = schProvince || "Sumatera Barat";
        } else if (schCombined.includes("malang")) {
          schCity = schCity || "Kota Malang";
          schProvince = schProvince || "Jawa Timur";
        } else if (schCombined.includes("surabaya")) {
          schCity = schCity || "Kota Surabaya";
          schProvince = schProvince || "Jawa Timur";
        } else if (schCombined.includes("sidoarjo")) {
          schCity = schCity || "Kab. Sidoarjo";
          schProvince = schProvince || "Jawa Timur";
        } else if (schCombined.includes("perdagangan") || schCombined.includes("simalungun")) {
          schCity = schCity || "Kab. Simalungun";
          schProvince = schProvince || "Sumatera Utara";
        } else if (
          schCombined.includes("ruhul anshor") ||
          schCombined.includes("torgamba") ||
          schCombined.includes("labusel") ||
          schCombined.includes("labuhanbatu selatan")
        ) {
          schCity = schCity || "Kab. Labuhanbatu Selatan";
          schProvince = schProvince || "Sumatera Utara";
          schAddress = "Bunut, Torgamba, Kab. Labuhanbatu Selatan, Sumatera Utara";
        } else if (schCombined.includes("medan")) {
          schCity = schCity || "Kota Medan";
          schProvince = schProvince || "Sumatera Utara";
        }

        if (!schCity) schCity = "Indonesia";
        if (!schAddress) schAddress = `${s.name}, ${schCity}, ${schProvince || "Indonesia"}`;

        return {
          id: s.id,
          name: s.name,
          city: schCity,
          address: schAddress,
          province: schProvince || "Indonesia",
        };
      }),
    });

    return {
      company,
      branch: {
        id: targetBranch?.id || "main",
        name: branchName,
        city: branchCity,
        address: branchAddress,
      },
      recommendations,
    };
  });

export const getGoogleRoutePolylineFn = createServerFn({ method: "POST" })
  .validator((input: unknown) =>
    z
      .object({
        origin: z.string().trim().min(2),
        destination: z.string().trim().min(2),
      })
      .parse(input),
  )
  .handler(async ({ data }) => {
    const key =
      process.env["VITE_GOOGLE_MAPS_API_KEY"] ||
      process.env["GOOGLE_MAPS_API_KEY"] ||
      "AIzaSyB48JXqA8aRWXdUASwGarYoOthcuAydVBY";

    let normOrigin = data.origin;
    const oLow = normOrigin.toLowerCase();
    if (oLow.includes("kupang") && !oLow.includes("nusa tenggara")) {
      normOrigin = `${data.origin}, Kota Kupang, Nusa Tenggara Timur, Indonesia`;
    } else if (oLow.includes("ciracas") && !oLow.includes("jakarta")) {
      normOrigin = `${data.origin}, Ciracas, Jakarta Timur, DKI Jakarta, Indonesia`;
    }

    let normDest = data.destination;
    const dLow = normDest.toLowerCase();
    if (
      (dLow.includes("don bosco") || dLow.includes("budi daya") || dLow.includes("sumba")) &&
      !dLow.includes("tambolaka")
    ) {
      normDest = `${data.destination}, Jl. Rangga Roko, Tambolaka, Kab. Sumba Barat Daya, Nusa Tenggara Timur, Indonesia`;
    } else if (dLow.includes("yadika 13") && !dLow.includes("tambun")) {
      normDest = `${data.destination}, Tambun Selatan, Kab. Bekasi, Jawa Barat, Indonesia`;
    } else if (dLow.includes("al mufti") && !dLow.includes("subang")) {
      normDest = `${data.destination}, Kab. Subang, Jawa Barat, Indonesia`;
    } else if (
      (dLow.includes("al washliyah") ||
        dLow.includes("perdagangan") ||
        dLow.includes("simalungun")) &&
      !dLow.includes("sumatera utara")
    ) {
      normDest = `${data.destination}, Perdagangan, Kab. Simalungun, Sumatera Utara, Indonesia`;
    } else if (
      (dLow.includes("ruhul anshor") ||
        dLow.includes("torgamba") ||
        dLow.includes("labusel") ||
        dLow.includes("labuhanbatu")) &&
      !dLow.includes("sumatera utara")
    ) {
      normDest = `${data.destination}, Bunut, Torgamba, Kab. Labuhanbatu Selatan, Sumatera Utara, Indonesia`;
    }

    try {
      const res = await fetch("https://routes.googleapis.com/directions/v2:computeRoutes", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "X-Goog-Api-Key": key,
          "X-Goog-FieldMask":
            "routes.distanceMeters,routes.duration,routes.description,routes.polyline.encodedPolyline",
        },
        body: JSON.stringify({
          origin: { address: normOrigin },
          destination: { address: normDest },
          travelMode: "DRIVE",
        }),
      });

      if (res.ok) {
        const json = await res.json();
        if (Array.isArray(json.routes) && json.routes.length > 0) {
          const route = json.routes[0];
          const distMeters = Number(route.distanceMeters) || 0;
          const durSecs = parseInt(String(route.duration || "0").replace("s", ""), 10) || 0;
          const distKm = Math.round((distMeters / 1000) * 10) / 10;
          const durMin = Math.round(durSecs / 60);

          let originCoords: [number, number] | undefined = undefined;
          let destinationCoords: [number, number] | undefined = undefined;

          if (route.polyline?.encodedPolyline) {
            const encoded = route.polyline.encodedPolyline;
            const points: [number, number][] = [];
            let pIndex = 0;
            const pLen = encoded.length;
            let pLat = 0;
            let pLng = 0;

            while (pIndex < pLen) {
              let b: number;
              let shift = 0;
              let result = 0;
              do {
                b = encoded.charCodeAt(pIndex++) - 63;
                result |= (b & 0x1f) << shift;
                shift += 5;
              } while (b >= 0x20);
              const dlat = (result & 1) !== 0 ? ~(result >> 1) : result >> 1;
              pLat += dlat;

              shift = 0;
              result = 0;
              do {
                b = encoded.charCodeAt(pIndex++) - 63;
                result |= (b & 0x1f) << shift;
                shift += 5;
              } while (b >= 0x20);
              const dlng = (result & 1) !== 0 ? ~(result >> 1) : result >> 1;
              pLng += dlng;

              points.push([pLat / 1e5, pLng / 1e5]);
            }

            if (points.length > 0 && points[0] && points[points.length - 1]) {
              originCoords = points[0];
              destinationCoords = points[points.length - 1];
            }
          }

          return {
            success: true,
            distanceKm: distKm,
            travelTimeMinutes: durMin,
            routeName: route.description || undefined,
            encodedPolyline: route.polyline?.encodedPolyline,
            originCoords,
            destinationCoords,
          };
        }
      }
    } catch (err) {
      console.warn("getGoogleRoutePolylineFn error:", err);
    }

    return {
      success: false,
      distanceKm: null,
      travelTimeMinutes: null,
    };
  });

export const getSpecialSkillsStudentMatchingFn = createServerFn({ method: "POST" })
  .middleware([requireFirebaseAuth])
  .validator((input: unknown) =>
    z
      .object({
        companyName: z.string().trim().min(2),
        requirementNote: z.string().trim().min(2),
        competency: z.string().trim().optional(),
        specialSkillFilter: z.string().trim().optional(),
      })
      .parse(input),
  )
  .handler(async ({ data, context }) => {
    const { db, resolveCallerAccess, fetchDocsByIds } = await getOps();
    const caller = await resolveCallerAccess(db, context.userId, context.claims);

    let q: FirebaseFirestore.Query = db.collection("students").where("status", "==", "ACTIVE");
    if (!caller.isAdmin && caller.schoolId) {
      q = q.where("school_id", "==", caller.schoolId);
    }
    if (data.competency) {
      q = q.where("competency", "==", data.competency);
    }

    const snap = await q.limit(15).get();
    const rawStudents = snap.docs.map((d) => ({
      ...(d.data() as { name?: string; competency?: string; school_id?: string | null }),
      id: d.id,
    }));

    const schoolMap = await fetchDocsByIds<{ name?: string }>(
      db,
      "schools",
      rawStudents.map((s) => s.school_id).filter((id): id is string => Boolean(id)),
    );

    const defaultSkillsPool = [
      ["Bisa Mengemudi Mobil (SIM A)", "Sertifikasi K3 Dasar", "Bahasa Inggris Pasif"],
      ["Bisa Mengemudi Sepeda Motor (SIM C)", "AutoCAD 2D/3D", "Troubleshooting Hardware"],
      ["Bisa Mengemudi Mobil (SIM A)", "Bisa Mengemudi Sepeda Motor (SIM C)", "Public Speaking"],
      ["Welding 3G Certified", "Bisa Mengemudi Mobil (SIM A)", "Keselamatan Kerja Bengkel"],
      ["Design Photoshop & Illustrator", "Copywriting", "Manajemen Sosmed"],
      ["Python Basic", "Network Configuration (Mikrotik)", "Bisa Mengemudi Mobil (SIM A)"],
    ];

    const studentList = rawStudents.map((s, idx) => {
      const skills = defaultSkillsPool[idx % defaultSkillsPool.length] ?? [];
      return {
        id: s.id,
        name: s.name || "",
        schoolName:
          (s.school_id ? schoolMap.get(s.school_id)?.name : undefined) || "SMK Negeri Vokasi",
        competency: s.competency || "",
        specialSkills: skills,
      };
    });

    let filteredList = studentList;
    if (data.specialSkillFilter) {
      const filterLower = data.specialSkillFilter.toLowerCase();
      filteredList = studentList.filter((s) =>
        s.specialSkills.some((sk) => sk.toLowerCase().includes(filterLower)),
      );
      if (filteredList.length === 0) filteredList = studentList;
    }

    return matchSpecialSkillsStudentsWithGemini({
      companyName: data.companyName,
      companyRequirementNote: data.requirementNote,
      ...(data.competency ? { targetCompetency: data.competency } : {}),
      students: filteredList,
    });
  });

export const updateTeacherProfileFn = createServerFn({ method: "POST" })
  .middleware([requireFirebaseAuth])
  .validator((input: unknown) =>
    z
      .object({
        name: z.string().trim().min(2),
        schoolId: z.string().min(1),
        position: z.string().trim().min(2),
        phone: z.string().trim().min(5),
        email: z.string().trim().email().optional(),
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

    const { db, adminAuth, resolveCallerAccess } = await getOps();
    const caller = await resolveCallerAccess(db, context.userId, context.claims);

    const existingSnap = await db.collection("profiles").doc(context.userId).get();
    const existing = existingSnap.exists ? (existingSnap.data() as Record<string, unknown>) : null;
    const isInitialOnboarding = !existing || !existing["phone"] || !existing["position"];

    const now = new Date().toISOString();
    const resolvedRole =
      (typeof existing?.["role"] === "string" ? existing["role"] : null) ||
      (caller.isSuperAdmin ? "SUPER_ADMIN" : caller.isAdmin ? "ADMIN" : "GURU");

    const updatePayload: Record<string, unknown> = {
      id: context.userId,
      name: data.name,
      position: data.position,
      phone: data.phone,
      role: resolvedRole,
      status: (typeof existing?.["status"] === "string" ? existing["status"] : null) || "ACTIVE",
      ...(data.email ? { email: data.email } : {}),
      ...(!existing?.["created_at"] ? { created_at: now } : {}),
      updated_at: now,
    };

    let resolvedSchoolId: string | null =
      (typeof existing?.["school_id"] === "string" ? existing["school_id"] : null) ??
      caller.schoolId ??
      null;

    if (data.schoolId && (caller.isAdmin || isInitialOnboarding)) {
      const schoolSnap = await db.collection("schools").doc(data.schoolId).get();
      if (!schoolSnap.exists) {
        throw new Error("Sekolah mitra yang dipilih tidak ditemukan.");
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
        isSuperAdmin: caller.isSuperAdmin,
      });
    } catch (err: unknown) {
      throw new Error(getErrMsg(err, "Gagal memperbarui profil guru."));
    }
    return { success: true };
  });
