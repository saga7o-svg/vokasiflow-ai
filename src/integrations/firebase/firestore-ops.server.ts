import { randomUUID } from "node:crypto";
import type { Auth } from "firebase-admin/auth";
import type { Firestore } from "firebase-admin/firestore";
import { getOrFetch } from "../../server/cache/ttl-cache.server.ts";
import {
  commitInBatches,
  evaluationDocId,
  quotaDocId,
  type AppRole,
  type BatchOp,
} from "./firestore-helpers.ts";

const readCounters = new Map<string, number>();

export function recordFirestoreReads(tag: string, count: number): void {
  if (count <= 0) return;
  readCounters.set(tag, (readCounters.get(tag) ?? 0) + count);
}

export function getFirestoreReadStats(): Record<string, number> {
  return Object.fromEntries(readCounters.entries());
}

export function resetFirestoreReadStats(): void {
  readCounters.clear();
}

export interface CallerAccess {
  uid: string;
  email: string;
  role: AppRole;
  isAdmin: boolean;
  isSuperAdmin: boolean;
  isDemo: boolean;
  schoolId: string | null;
}

export function isDemoEmailValue(email?: string | null): boolean {
  if (!email) return false;
  const lower = email.toLowerCase().trim();
  return lower === "admin@example.com" || lower === "guru@example.com";
}

export function isSuperAdminEmailValue(email?: string | null): boolean {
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

export async function fetchAllDocs<T extends Record<string, unknown>>(
  db: Firestore,
  collectionName: string,
): Promise<Array<T & { id: string }>> {
  const snap = await db.collection(collectionName).get();
  recordFirestoreReads(`fetchAllDocs:${collectionName}`, snap.size || 1);
  return snap.docs.map((doc) => ({
    ...(doc.data() as T),
    id: doc.id,
  }));
}

export async function fetchDocsByIds<T extends Record<string, unknown>>(
  db: Firestore,
  collectionName: string,
  ids: string[],
): Promise<Map<string, T & { id: string }>> {
  const uniqueIds = Array.from(
    new Set(ids.filter((id) => typeof id === "string" && id.length > 0)),
  );
  const result = new Map<string, T & { id: string }>();
  if (uniqueIds.length === 0) return result;

  for (let i = 0; i < uniqueIds.length; i += 100) {
    const slice = uniqueIds.slice(i, i + 100);
    const refs = slice.map((id) => db.collection(collectionName).doc(id));
    const snaps = await db.getAll(...refs);
    recordFirestoreReads(`fetchDocsByIds:${collectionName}`, slice.length);
    for (const snap of snaps) {
      if (snap.exists) {
        result.set(snap.id, {
          ...(snap.data() as T),
          id: snap.id,
        });
      }
    }
  }
  return result;
}

export async function queryInChunks<T extends Record<string, unknown>>(
  db: Firestore,
  collectionName: string,
  field: string,
  values: string[],
): Promise<Array<T & { id: string }>> {
  const uniqueVals = Array.from(
    new Set(values.filter((v) => typeof v === "string" && v.length > 0)),
  );
  if (uniqueVals.length === 0) return [];

  const results: Array<T & { id: string }> = [];
  for (let i = 0; i < uniqueVals.length; i += 30) {
    const chunk = uniqueVals.slice(i, i + 30);
    const snap = await db.collection(collectionName).where(field, "in", chunk).get();
    recordFirestoreReads(`queryInChunks:${collectionName}`, snap.size || 1);
    for (const doc of snap.docs) {
      results.push({
        ...(doc.data() as T),
        id: doc.id,
      });
    }
  }
  return results;
}

export async function writeAuditLog(
  db: Firestore,
  entry: {
    user_id?: string | null;
    user_email?: string | null;
    action: string;
    entity: string;
    entity_id?: string | null;
    detail?: string | null;
  },
): Promise<void> {
  try {
    const id = randomUUID();
    await db
      .collection("audit_logs")
      .doc(id)
      .set({
        id,
        user_id: entry.user_id ?? null,
        user_email: entry.user_email ?? null,
        action: entry.action,
        entity: entry.entity,
        entity_id: entry.entity_id ?? null,
        detail: entry.detail ?? null,
        created_at: new Date().toISOString(),
      });
  } catch {
    // Non-blocking audit log
  }
}

export async function cascadeDeleteInternships(
  db: Firestore,
  internshipIds: string[],
): Promise<void> {
  const uniqueIds = Array.from(new Set(internshipIds.filter(Boolean)));
  if (uniqueIds.length === 0) return;

  const [reports, attendanceRows, evaluationByField] = await Promise.all([
    queryInChunks(db, "internship_reports", "internship_id", uniqueIds),
    queryInChunks(db, "attendance", "internship_id", uniqueIds),
    queryInChunks(db, "evaluations", "internship_id", uniqueIds),
  ]);

  const ops: BatchOp[] = [];
  for (const r of reports) {
    ops.push((b) => b.delete(db.collection("internship_reports").doc(r.id)));
  }
  for (const a of attendanceRows) {
    ops.push((b) => b.delete(db.collection("attendance").doc(a.id)));
  }
  const evalDocIds = new Set<string>(evaluationByField.map((e) => e.id));
  for (const intId of uniqueIds) {
    evalDocIds.add(evaluationDocId(intId));
  }
  for (const evalId of evalDocIds) {
    ops.push((b) => b.delete(db.collection("evaluations").doc(evalId)));
  }
  for (const intId of uniqueIds) {
    ops.push((b) => b.delete(db.collection("internships").doc(intId)));
  }

  await commitInBatches(db, ops);
}

export async function resolveCallerAccess(
  db: Firestore,
  userId: string,
  claims?: Record<string, unknown>,
): Promise<CallerAccess> {
  const claimEmail = typeof claims?.["email"] === "string" ? (claims["email"] as string) : "";
  const claimRoleRaw = typeof claims?.["role"] === "string" ? (claims["role"] as string) : "";
  const claimRole = claimRoleRaw.toUpperCase();
  const claimSchoolId =
    typeof claims?.["schoolId"] === "string" && (claims["schoolId"] as string).length > 0
      ? (claims["schoolId"] as string)
      : null;

  const claimIsSuperAdmin =
    claims?.["isSuperAdmin"] === true ||
    claimRole === "SUPER_ADMIN" ||
    isSuperAdminEmailValue(claimEmail);
  const claimIsAdmin = claimIsSuperAdmin || claimRole === "ADMIN";
  const claimIsDemo = claims?.["isDemo"] === true || isDemoEmailValue(claimEmail);

  // Fast-path: trust verified Firebase Custom Claims when role & tenant scope are present,
  // avoiding 1 profiles/{uid} read on every RPC call.
  if (claimIsAdmin || (claimRole === "GURU" && claimSchoolId !== null)) {
    return {
      uid: userId,
      email: claimEmail,
      role: claimIsSuperAdmin ? "SUPER_ADMIN" : claimIsAdmin ? "ADMIN" : "GURU",
      isAdmin: claimIsAdmin,
      isSuperAdmin: claimIsSuperAdmin,
      isDemo: claimIsDemo,
      schoolId: claimIsAdmin ? null : claimSchoolId,
    };
  }

  let prof: Record<string, unknown> | null = null;
  try {
    const profSnap = await db.collection("profiles").doc(userId).get();
    recordFirestoreReads("resolveCallerAccess:profileFallback", 1);
    prof = profSnap.exists ? (profSnap.data() as Record<string, unknown>) : null;
  } catch (err) {
    console.warn("resolveCallerAccess profile read fallback to claims:", err);
  }

  const email = claimEmail || (typeof prof?.["email"] === "string" && prof["email"]) || "";
  const isSuperAdmin = isSuperAdminEmailValue(email);
  const isDemo = isDemoEmailValue(email);
  const isDemoAdmin = email.toLowerCase().trim() === "admin@example.com";

  const storedRole = typeof prof?.["role"] === "string" ? prof["role"].toUpperCase() : "";
  const hasAdminFlag =
    storedRole === "ADMIN" ||
    storedRole === "SUPER_ADMIN" ||
    claimIsAdmin ||
    isDemoAdmin ||
    isSuperAdmin;

  const role: AppRole = isSuperAdmin ? "SUPER_ADMIN" : hasAdminFlag ? "ADMIN" : "GURU";
  const schoolId =
    (typeof prof?.["school_id"] === "string" ? prof["school_id"] : null) ?? claimSchoolId ?? null;

  return {
    uid: userId,
    email,
    role,
    isAdmin: hasAdminFlag,
    isSuperAdmin,
    isDemo,
    schoolId,
  };
}

export async function upsertFirebaseUserWithProfile(
  adminAuth: Auth,
  db: Firestore,
  params: {
    name: string;
    email: string;
    password: string;
    role: "ADMIN" | "GURU";
    schoolId: string | null;
    phone?: string | null;
    position?: string | null;
  },
): Promise<{ uid: string; email: string; role: AppRole }> {
  const cleanEmail = params.email.toLowerCase().trim();
  const superAdmin = isSuperAdminEmailValue(cleanEmail);
  const demo = isDemoEmailValue(cleanEmail);
  const effectiveBaseRole: "ADMIN" | "GURU" = superAdmin ? "ADMIN" : params.role;
  const resolvedSchoolId = effectiveBaseRole === "ADMIN" ? null : params.schoolId;

  let uid: string;
  try {
    const existing = await adminAuth.getUserByEmail(cleanEmail);
    uid = existing.uid;
    await adminAuth.updateUser(uid, {
      password: params.password,
      displayName: params.name,
      emailVerified: true,
    });
  } catch (err: unknown) {
    const errCode = (err as { code?: string })?.code;
    if (errCode && errCode !== "auth/user-not-found") {
      throw err;
    }
    const created = await adminAuth.createUser({
      email: cleanEmail,
      password: params.password,
      displayName: params.name,
      emailVerified: true,
    });
    uid = created.uid;
  }

  const finalRole: AppRole = superAdmin ? "SUPER_ADMIN" : effectiveBaseRole;
  await adminAuth.setCustomUserClaims(uid, {
    role: finalRole,
    schoolId: resolvedSchoolId,
    isDemo: demo,
    isSuperAdmin: superAdmin,
  });

  const now = new Date().toISOString();
  const existingProf = await db.collection("profiles").doc(uid).get();
  const defaultPosition =
    effectiveBaseRole === "ADMIN" ? "Administrator" : "Guru Pembimbing Magang";

  await db
    .collection("profiles")
    .doc(uid)
    .set(
      {
        id: uid,
        name: params.name,
        email: cleanEmail,
        school_id: resolvedSchoolId,
        role: finalRole,
        phone: params.phone ?? (existingProf.data()?.["phone"] as string | null) ?? null,
        position: params.position || defaultPosition,
        status: "ACTIVE",
        created_at: (existingProf.data()?.["created_at"] as string | undefined) ?? now,
        updated_at: now,
      },
      { merge: true },
    );

  return { uid, email: cleanEmail, role: finalRole };
}

export async function submitInternshipTx(
  db: Firestore,
  params: {
    caller: CallerAccess;
    student_id: string;
    company_id: string;
    competency: string;
    period: string;
    start_date: string;
    end_date: string;
  },
): Promise<string> {
  const qId = quotaDocId(params.company_id, params.competency, params.period);
  const newInternshipId = randomUUID();
  const now = new Date().toISOString();

  await db.runTransaction(async (tx) => {
    const studentSnap = await tx.get(db.collection("students").doc(params.student_id));
    if (!studentSnap.exists) {
      throw new Error("STUDENT_NOT_FOUND");
    }
    const student = studentSnap.data() as { school_id?: string | null };
    const studentSchoolId = student.school_id ?? null;

    if (!params.caller.isAdmin && studentSchoolId !== params.caller.schoolId) {
      throw new Error("FORBIDDEN_SCHOOL");
    }

    const activeInternshipsSnap = await tx.get(
      db
        .collection("internships")
        .where("student_id", "==", params.student_id)
        .where("status", "in", ["SUBMITTED", "APPROVED", "ACTIVE"]),
    );
    if (!activeInternshipsSnap.empty) {
      throw new Error("STUDENT_ALREADY_PLACED");
    }

    const quotaRef = db.collection("company_quotas").doc(qId);
    const quotaSnap = await tx.get(quotaRef);
    if (!quotaSnap.exists) {
      throw new Error("QUOTA_NOT_FOUND");
    }
    const quotaData = quotaSnap.data() as { quota?: number; used_quota?: number };
    const maxQuota = Number(quotaData.quota ?? 0);
    const usedQuota = Number(quotaData.used_quota ?? 0);
    if (usedQuota >= maxQuota) {
      throw new Error("QUOTA_FULL");
    }

    tx.set(db.collection("internships").doc(newInternshipId), {
      id: newInternshipId,
      student_id: params.student_id,
      school_id: studentSchoolId,
      company_id: params.company_id,
      competency: params.competency,
      period: params.period,
      start_date: params.start_date,
      end_date: params.end_date,
      status: "SUBMITTED",
      submitted_by: params.caller.uid,
      approved_by: null,
      approval_note: null,
      rejection_note: null,
      created_at: now,
      updated_at: now,
    });

    const logId = randomUUID();
    tx.set(db.collection("audit_logs").doc(logId), {
      id: logId,
      user_id: params.caller.uid,
      user_email: params.caller.email || null,
      action: "SUBMIT",
      entity: "internship",
      entity_id: newInternshipId,
      detail: "Pengajuan magang dibuat",
      created_at: now,
    });
  });

  return newInternshipId;
}

export async function decideInternshipTx(
  db: Firestore,
  params: {
    caller: CallerAccess;
    id: string;
    decision: "APPROVE" | "REJECT";
    note: string;
  },
): Promise<void> {
  if (!params.caller.isAdmin) {
    throw new Error("FORBIDDEN");
  }

  const now = new Date().toISOString();
  await db.runTransaction(async (tx) => {
    const intRef = db.collection("internships").doc(params.id);
    const intSnap = await tx.get(intRef);
    if (!intSnap.exists) {
      throw new Error("NOT_FOUND");
    }

    const intern = intSnap.data() as {
      status?: string;
      company_id?: string;
      competency?: string;
      period?: string;
    };
    if (intern.status !== "SUBMITTED") {
      throw new Error("INVALID_STATUS");
    }

    if (params.decision === "APPROVE") {
      const qId = quotaDocId(intern.company_id || "", intern.competency || "", intern.period || "");
      const quotaRef = db.collection("company_quotas").doc(qId);
      const quotaSnap = await tx.get(quotaRef);
      if (!quotaSnap.exists) {
        throw new Error("QUOTA_NOT_FOUND");
      }
      const qData = quotaSnap.data() as { quota?: number; used_quota?: number };
      const maxQuota = Number(qData.quota ?? 0);
      const usedQuota = Number(qData.used_quota ?? 0);
      if (usedQuota >= maxQuota) {
        throw new Error("QUOTA_FULL");
      }

      tx.update(quotaRef, {
        used_quota: usedQuota + 1,
        updated_at: now,
      });
      tx.update(intRef, {
        status: "APPROVED",
        approved_by: params.caller.uid,
        approval_note: params.note,
        updated_at: now,
      });
    } else {
      tx.update(intRef, {
        status: "REJECTED",
        approved_by: params.caller.uid,
        rejection_note: params.note,
        updated_at: now,
      });
    }

    const logId = randomUUID();
    tx.set(db.collection("audit_logs").doc(logId), {
      id: logId,
      user_id: params.caller.uid,
      user_email: params.caller.email || null,
      action: params.decision,
      entity: "internship",
      entity_id: params.id,
      detail: params.note,
      created_at: now,
    });
  });
}

export interface EvaluationRecord {
  id: string;
  internship_id: string;
  school_id: string | null;
  technical_score: number;
  non_technical_score: number;
  discipline_score: number;
  attendance_score: number;
  final_score: number;
  evaluator_name: string;
  notes: string;
  created_at: string;
  updated_at: string;
}

export async function saveEvaluationTx(
  db: Firestore,
  params: {
    caller: CallerAccess;
    internship_id: string;
    technical_score: number;
    non_technical_score: number;
    discipline_score: number;
    evaluator_name: string;
    notes: string;
  },
): Promise<EvaluationRecord> {
  const now = new Date().toISOString();
  const evalId = evaluationDocId(params.internship_id);

  return db.runTransaction(async (tx) => {
    const intSnap = await tx.get(db.collection("internships").doc(params.internship_id));
    if (!intSnap.exists) {
      throw new Error("Data magang tidak ditemukan.");
    }
    const intern = intSnap.data() as { school_id?: string | null };
    if (!params.caller.isAdmin && intern.school_id !== params.caller.schoolId) {
      throw new Error("Anda tidak memiliki akses ke data ini.");
    }

    const attSnap = await tx.get(
      db.collection("attendance").where("internship_id", "==", params.internship_id),
    );
    const totalAtt = attSnap.size;
    let presentCount = 0;
    let lateCount = 0;
    for (const doc of attSnap.docs) {
      const st = doc.data()["status"];
      if (st === "PRESENT") presentCount += 1;
      else if (st === "LATE") lateCount += 1;
    }

    const attendanceScore =
      totalAtt === 0
        ? 0
        : Math.round((((presentCount + 0.5 * lateCount) * 100) / totalAtt) * 100) / 100;

    const finalScore =
      Math.round(
        (params.technical_score * 0.4 +
          params.non_technical_score * 0.25 +
          params.discipline_score * 0.2 +
          attendanceScore * 0.15) *
          100,
      ) / 100;

    const evalRef = db.collection("evaluations").doc(evalId);
    const existingEval = await tx.get(evalRef);
    const createdAt = existingEval.exists
      ? ((existingEval.data()?.["created_at"] as string | undefined) ?? now)
      : now;

    const payload = {
      id: evalId,
      internship_id: params.internship_id,
      school_id: intern.school_id ?? null,
      technical_score: params.technical_score,
      non_technical_score: params.non_technical_score,
      discipline_score: params.discipline_score,
      attendance_score: attendanceScore,
      final_score: finalScore,
      evaluator_name: params.evaluator_name,
      notes: params.notes,
      created_at: createdAt,
      updated_at: now,
    };

    tx.set(evalRef, payload, { merge: false });

    const logId = randomUUID();
    tx.set(db.collection("audit_logs").doc(logId), {
      id: logId,
      user_id: params.caller.uid,
      user_email: params.caller.email || null,
      action: "EVALUATE",
      entity: "internship",
      entity_id: params.internship_id,
      detail: "Penilaian diperbarui",
      created_at: now,
    });

    return payload;
  });
}

export async function computeSchoolPerformance(
  db: Firestore,
  scope: { isAdmin: boolean; schoolId: string | null },
) {
  const cacheKey = scope.isAdmin
    ? "performance:admin"
    : `performance:school:${scope.schoolId ?? "none"}`;
  return getOrFetch(cacheKey, 120_000, async () => {
    let scopedSchools: Array<{ id: string; name?: string; city?: string | null }> = [];
    let students: Array<{ id: string; school_id?: string | null }> = [];
    let internships: Array<{ id: string; school_id?: string | null; status?: string }> = [];
    let evaluations: Array<{
      id: string;
      internship_id?: string;
      final_score?: number;
      attendance_score?: number;
      discipline_score?: number;
    }> = [];

    if (scope.isAdmin) {
      const [schools, allStudents, allInternships, allEvaluations] = await Promise.all([
        getOrFetch("schools:all", 180_000, () =>
          fetchAllDocs<{ name?: string; city?: string | null }>(db, "schools"),
        ),
        fetchAllDocs<{ school_id?: string | null }>(db, "students"),
        fetchAllDocs<{ school_id?: string | null; status?: string }>(db, "internships"),
        fetchAllDocs<{
          internship_id?: string;
          final_score?: number;
          attendance_score?: number;
          discipline_score?: number;
        }>(db, "evaluations"),
      ]);
      scopedSchools = schools;
      students = allStudents;
      internships = allInternships;
      evaluations = allEvaluations;
    } else if (scope.schoolId) {
      const targetSchoolId = scope.schoolId;
      const [schoolSnap, stuSnap, intSnap] = await Promise.all([
        db.collection("schools").doc(targetSchoolId).get(),
        db.collection("students").where("school_id", "==", targetSchoolId).get(),
        db.collection("internships").where("school_id", "==", targetSchoolId).get(),
      ]);
      recordFirestoreReads(
        "performance:scopedSchool",
        1 + (stuSnap.size || 1) + (intSnap.size || 1),
      );

      if (schoolSnap.exists) {
        scopedSchools = [
          {
            ...(schoolSnap.data() as { name?: string; city?: string | null }),
            id: schoolSnap.id,
          },
        ];
      }
      students = stuSnap.docs.map((d) => ({
        ...(d.data() as { school_id?: string | null }),
        id: d.id,
      }));
      internships = intSnap.docs.map((d) => ({
        ...(d.data() as { school_id?: string | null; status?: string }),
        id: d.id,
      }));
      evaluations = await queryInChunks<{
        internship_id?: string;
        final_score?: number;
        attendance_score?: number;
        discipline_score?: number;
      }>(
        db,
        "evaluations",
        "internship_id",
        internships.map((i) => i.id),
      );
    }

    const internshipSchoolMap = new Map<string, string>();
    for (const i of internships) {
      if (i.school_id) internshipSchoolMap.set(i.id, i.school_id);
    }

    const evalBySchool = new Map<
      string,
      { finalSum: number; attSum: number; discSum: number; count: number }
    >();
    for (const ev of evaluations) {
      const sId = ev.internship_id ? internshipSchoolMap.get(ev.internship_id) : undefined;
      if (!sId) continue;
      const acc = evalBySchool.get(sId) ?? { finalSum: 0, attSum: 0, discSum: 0, count: 0 };
      acc.finalSum += Number(ev.final_score ?? 0);
      acc.attSum += Number(ev.attendance_score ?? 0);
      acc.discSum += Number(ev.discipline_score ?? 0);
      acc.count += 1;
      evalBySchool.set(sId, acc);
    }

    const insBySchool = new Map<string, { total: number; completed: number }>();
    for (const i of internships) {
      if (!i.school_id) continue;
      if (!["ACTIVE", "COMPLETED", "CANCELLED"].includes(i.status || "")) continue;
      const acc = insBySchool.get(i.school_id) ?? { total: 0, completed: 0 };
      acc.total += 1;
      if (i.status === "COMPLETED") acc.completed += 1;
      insBySchool.set(i.school_id, acc);
    }

    const studentsBySchool = new Map<string, number>();
    for (const st of students) {
      if (!st.school_id) continue;
      studentsBySchool.set(st.school_id, (studentsBySchool.get(st.school_id) ?? 0) + 1);
    }

    const round2 = (n: number) => Math.round(n * 100) / 100;

    return scopedSchools
      .map((sc) => {
        const stCount = studentsBySchool.get(sc.id) ?? 0;
        const ins = insBySchool.get(sc.id) ?? { total: 0, completed: 0 };
        const ev = evalBySchool.get(sc.id);

        const avgFinal = ev && ev.count > 0 ? ev.finalSum / ev.count : 0;
        const avgAtt = ev && ev.count > 0 ? ev.attSum / ev.count : 0;
        const avgDisc = ev && ev.count > 0 ? ev.discSum / ev.count : 0;

        const rawSuccess = ins.total === 0 ? 0 : (ins.completed * 100) / ins.total;
        const rawDiscipline = avgAtt * 0.6 + avgDisc * 0.4;
        const rawScore = avgFinal * 0.5 + rawSuccess * 0.3 + rawDiscipline * 0.2;

        return {
          school_id: sc.id,
          school_name: sc.name || "-",
          city: sc.city ?? null,
          total_students: stCount,
          total_internships: ins.total,
          completed_internships: ins.completed,
          industry_score: round2(avgFinal),
          success_rate: round2(rawSuccess),
          discipline_score: round2(rawDiscipline),
          score: round2(rawScore),
        };
      })
      .sort((a, b) => b.score - a.score);
  });
}
