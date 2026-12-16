import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { requireFirebaseAuth } from "@/integrations/firebase/auth-middleware";
import { DUMMY_STUDENTS } from "@/lib/demo-data";
import { extractMetadata, stripMetadata } from "@/lib/meta-serializer";
import { assertAdminCaller, assertNotDemo, getErrMsg, isDemoEmail } from "./shared";
import type { StudentDoc } from "./types";

export const listStudents = createServerFn({ method: "GET" })
  .middleware([requireFirebaseAuth])
  .handler(async ({ context }) => {
    if (isDemoEmail(context.claims?.email)) {
      return DUMMY_STUDENTS;
    }

    const { db, resolveCallerAccess, fetchAllDocs, getCachedSchools } = await (
      await import("./context.server")
    ).getOps();
    const caller = await resolveCallerAccess(db, context.userId, context.claims);

    let studentRows: StudentDoc[];
    let cachedSchools: Awaited<ReturnType<typeof getCachedSchools>>;
    try {
      if (caller.isAdmin) {
        studentRows = await fetchAllDocs<Omit<StudentDoc, "id">>(db, "students");
      } else if (caller.schoolId) {
        const snap = await db
          .collection("students")
          .where("school_id", "==", caller.schoolId)
          .get();
        studentRows = snap.docs.map((d) => ({ ...(d.data() as Omit<StudentDoc, "id">), id: d.id }));
      } else {
        studentRows = [];
      }

      studentRows.sort((a, b) => (a.name || "").localeCompare(b.name || ""));
      cachedSchools = await getCachedSchools();
    } catch (err) {
      const msg = getErrMsg(err);
      if (/RESOURCE_EXHAUSTED|Quota exceeded/i.test(msg)) {
        throw new Error(
          "Kuota pembacaan harian Firestore sementara penuh. Silakan coba lagi setelah reset kuota harian atau gunakan akun Demo.",
        );
      }
      throw err;
    }
    const schoolMap = new Map(cachedSchools.map((s) => [s.id, s]));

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
    const {
      db,
      resolveCallerAccess,
      fetchAllDocs,
      getCachedSchools,
      commitInBatches,
      writeAuditLog,
    } = await (await import("./context.server")).getOps();
    const caller = await resolveCallerAccess(db, context.userId, context.claims);
    assertAdminCaller(caller);

    const { students, upsert } = data;
    const now = new Date().toISOString();

    const existingSchools = await getCachedSchools();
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
    if (missingSchools.size > 0) {
      await (await import("./context.server")).invalidateServerCaches("schools:");
    }
    await (await import("./context.server")).invalidateServerCaches("dashboard:", "performance:");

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
    const { db, resolveCallerAccess, cascadeDeleteInternships, writeAuditLog } = await (
      await import("./context.server")
    ).getOps();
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
    await (await import("./context.server")).invalidateServerCaches("dashboard:", "performance:");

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
    } = await (await import("./context.server")).getOps();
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
    await (await import("./context.server")).invalidateServerCaches("dashboard:", "performance:");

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
    const { db, resolveCallerAccess, fetchDocsByIds, commitInBatches, writeAuditLog } = await (
      await import("./context.server")
    ).getOps();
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
    await (await import("./context.server")).invalidateServerCaches("dashboard:", "performance:");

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
    } = await (await import("./context.server")).getOps();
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
    await (await import("./context.server")).invalidateServerCaches("dashboard:", "performance:");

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
    const { db, resolveCallerAccess, writeAuditLog } = await (
      await import("./context.server")
    ).getOps();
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
    await (await import("./context.server")).invalidateServerCaches("dashboard:", "performance:");
    return { ok: true };
  });
