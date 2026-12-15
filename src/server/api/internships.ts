import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { requireFirebaseAuth } from "@/integrations/firebase/auth-middleware";
import { DUMMY_INTERNSHIPS } from "@/lib/demo-data";
import { mergeMetadata } from "@/lib/meta-serializer";
import {
  assertAdminCaller,
  assertNotDemo,
  findMatchingCompanyId,
  getErrMsg,
  isDemoEmail,
  normalizeInternshipStatus,
} from "./shared";
import type {
  AttendanceDoc,
  CompanyDoc,
  CompanyQuotaDoc,
  EvaluationDoc,
  InternshipListItem,
  InternshipReportDoc,
  SchoolDoc,
  StudentDoc,
} from "./types";

export const listPendingInternships = createServerFn({ method: "GET" })
  .middleware([requireFirebaseAuth])
  .handler(async ({ context }): Promise<InternshipListItem[]> => {
    if (isDemoEmail(context.claims?.email)) {
      return DUMMY_INTERNSHIPS.filter((d) => d.status === "SUBMITTED")
        .slice(0, 5)
        .map((d): InternshipListItem => ({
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

    try {
      const ops = await (await import("./context.server")).getOps();
      const { db, resolveCallerAccess, recordFirestoreReads } = ops;
      const caller = await resolveCallerAccess(db, context.userId, context.claims);

      let pendingDocs: Array<Record<string, unknown> & { id: string }>;
      if (caller.isAdmin) {
        const snap = await db
          .collection("internships")
          .where("status", "==", "SUBMITTED")
          .limit(5)
          .get();
        recordFirestoreReads("listPendingInternships:admin", snap.size || 1);
        pendingDocs = snap.docs.map((d) => ({
          ...(d.data() as Record<string, unknown>),
          id: d.id,
        }));
      } else if (caller.schoolId) {
        const snap = await db
          .collection("internships")
          .where("school_id", "==", caller.schoolId)
          .get();
        recordFirestoreReads("listPendingInternships:guru", snap.size || 1);
        pendingDocs = snap.docs
          .map((d) => ({ ...(d.data() as Record<string, unknown>), id: d.id }))
          .filter((d) => d["status"] === "SUBMITTED")
          .slice(0, 5);
      } else {
        pendingDocs = [];
      }

      return await (
        await import("./context.server")
      ).hydrateInternshipItems(db, ops, pendingDocs, "none");
    } catch (err) {
      console.warn("listPendingInternships error, returning empty list fallback:", err);
      return [];
    }
  });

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

    try {
      const ops = await (await import("./context.server")).getOps();
      const { db, resolveCallerAccess, fetchAllDocs, recordFirestoreReads } = ops;
      const caller = await resolveCallerAccess(db, context.userId, context.claims);

      let internships: Array<Record<string, unknown> & { id: string }>;
      if (caller.isAdmin) {
        internships = await fetchAllDocs<Record<string, unknown>>(db, "internships");
      } else if (caller.schoolId) {
        const snap = await db
          .collection("internships")
          .where("school_id", "==", caller.schoolId)
          .get();
        recordFirestoreReads("listInternships:guru", snap.size || 1);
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

      return await (
        await import("./context.server")
      ).hydrateInternshipItems(db, ops, internships, caller.isAdmin ? "all" : "chunks");
    } catch (err) {
      console.warn("listInternships error, returning empty list fallback:", err);
      return [];
    }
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
    const {
      db,
      resolveCallerAccess,
      fetchAllDocs,
      getCachedSchools,
      getCachedCompanies,
      commitInBatches,
      writeAuditLog,
    } = await (await import("./context.server")).getOps();
    const caller = await resolveCallerAccess(db, context.userId, context.claims);
    assertAdminCaller(caller);

    const { items, upsert } = data;
    const now = new Date().toISOString();

    const [schoolsList, companiesList, existingStudents, existingInternships] = await Promise.all([
      getCachedSchools(),
      getCachedCompanies(),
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
        const newComp: CompanyDoc = {
          id: compId,
          name: rawTarget,
          company_code: `PKT-${String(compIdx++).padStart(3, "0")}`,
          city: item.city || "Indonesia",
          industry: "Perbankan / Pengelolaan Kas",
          address: null,
          province: null,
          contact_name: null,
          contact_email: null,
          contact_phone: null,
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
    await (
      await import("./context.server")
    ).invalidateServerCaches("schools:", "companies:", "dashboard:", "performance:", "forecast:");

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
    const { db, resolveCallerAccess, fetchAllDocs, getCachedSchools, getCachedCompanies } = await (
      await import("./context.server")
    ).getOps();
    const caller = await resolveCallerAccess(db, context.userId, context.claims);
    assertAdminCaller(caller);

    const now = new Date().toISOString();
    const [allSchools, allCompanies, allStudents] = await Promise.all([
      getCachedSchools(),
      getCachedCompanies(),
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

    await (
      await import("./context.server")
    ).invalidateServerCaches("schools:", "companies:", "dashboard:", "performance:", "forecast:");

    return { success: true };
  });

export const deleteInternshipParticipant = createServerFn({ method: "POST" })
  .middleware([requireFirebaseAuth])
  .validator((input: unknown) => z.object({ id: z.string().min(1) }).parse(input))
  .handler(async ({ data, context }) => {
    assertNotDemo(context);
    const { db, resolveCallerAccess, cascadeDeleteInternships, writeAuditLog } = await (
      await import("./context.server")
    ).getOps();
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
    await (
      await import("./context.server")
    ).invalidateServerCaches("dashboard:", "performance:", "forecast:", "companies:");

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
    const { db, resolveCallerAccess, fetchDocsByIds, commitInBatches, writeAuditLog } = await (
      await import("./context.server")
    ).getOps();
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
    await (
      await import("./context.server")
    ).invalidateServerCaches("dashboard:", "performance:", "forecast:", "companies:");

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
    const { db, resolveCallerAccess, cascadeDeleteInternships, writeAuditLog } = await (
      await import("./context.server")
    ).getOps();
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
    await (
      await import("./context.server")
    ).invalidateServerCaches("dashboard:", "performance:", "forecast:", "companies:");

    return { success: true, count: data.ids.length };
  });

export const getInternship = createServerFn({ method: "GET" })
  .middleware([requireFirebaseAuth])
  .validator((input: unknown) => z.object({ id: z.string().min(1) }).parse(input))
  .handler(async ({ data, context }) => {
    const { db, resolveCallerAccess, quotaDocId, evaluationDocId } = await (
      await import("./context.server")
    ).getOps();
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

    const { db, resolveCallerAccess, submitInternshipTx } = await (
      await import("./context.server")
    ).getOps();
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
    await (
      await import("./context.server")
    ).invalidateServerCaches("dashboard:", "performance:", "forecast:", "companies:");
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
    const { db, resolveCallerAccess, decideInternshipTx } = await (
      await import("./context.server")
    ).getOps();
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
    await (
      await import("./context.server")
    ).invalidateServerCaches("dashboard:", "performance:", "forecast:", "companies:");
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
    const { db, resolveCallerAccess, writeAuditLog } = await (
      await import("./context.server")
    ).getOps();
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
    await (
      await import("./context.server")
    ).invalidateServerCaches("dashboard:", "performance:", "forecast:", "companies:");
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
    const { db, resolveCallerAccess, writeAuditLog } = await (
      await import("./context.server")
    ).getOps();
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
    const { db, resolveCallerAccess, attendanceDocId } = await (
      await import("./context.server")
    ).getOps();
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
    const { db, resolveCallerAccess, saveEvaluationTx } = await (
      await import("./context.server")
    ).getOps();
    const caller = await resolveCallerAccess(db, context.userId, context.claims);

    try {
      const saved = await saveEvaluationTx(db, {
        caller,
        ...data,
      });
      await (await import("./context.server")).invalidateServerCaches("dashboard:", "performance:");
      return { ok: true, evaluation: saved };
    } catch (err: unknown) {
      const msg = getErrMsg(err, "");
      if (msg.includes("akses")) throw err instanceof Error ? err : new Error(msg);
      throw new Error("Penilaian gagal disimpan. Silakan coba lagi.");
    }
  });
