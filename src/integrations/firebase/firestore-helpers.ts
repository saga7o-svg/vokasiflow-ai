import { Timestamp, type Firestore, type WriteBatch } from "firebase-admin/firestore";

export type AppRole = "SUPER_ADMIN" | "ADMIN" | "GURU";

export function slugifyKeyPart(value: string): string {
  return value
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "");
}

export function quotaDocId(companyId: string, competency: string, period: string): string {
  return `${companyId}_${slugifyKeyPart(competency)}_${period.trim()}`;
}

export function attendanceDocId(internshipId: string, date: string): string {
  return `${internshipId}_${date.trim()}`;
}

export function evaluationDocId(internshipId: string): string {
  return internshipId;
}

export function toIsoString(val: unknown): string {
  if (!val) return new Date(0).toISOString();
  if (typeof val === "string") return val;
  if (val instanceof Date) return val.toISOString();
  if (val instanceof Timestamp) return val.toDate().toISOString();
  if (typeof (val as { toDate?: () => Date }).toDate === "function") {
    return (val as { toDate: () => Date }).toDate().toISOString();
  }
  return String(val);
}

export type BatchOp = (batch: WriteBatch) => void;

/**
 * Commits Firestore write/delete operations in chunks of at most 400
 * to stay safely below Firestore's 500-operation per-batch limit.
 */
export async function commitInBatches(
  db: Firestore,
  ops: BatchOp[],
  chunkSize = 400,
): Promise<void> {
  for (let i = 0; i < ops.length; i += chunkSize) {
    const batch = db.batch();
    const slice = ops.slice(i, i + chunkSize);
    for (const op of slice) {
      op(batch);
    }
    await batch.commit();
  }
}

export async function getUserRoleAndSchool(
  db: Firestore,
  uid: string,
  claims?: Record<string, unknown>,
): Promise<{ role: AppRole; schoolId: string | null; email: string }> {
  const claimRole = typeof claims?.["role"] === "string" ? (claims["role"] as string) : null;
  const claimSchool =
    typeof claims?.["schoolId"] === "string" ? (claims["schoolId"] as string) : null;
  const claimEmail = typeof claims?.["email"] === "string" ? (claims["email"] as string) : "";

  const snap = await db.collection("profiles").doc(uid).get();
  if (snap.exists) {
    const data = snap.data() as {
      role?: string;
      school_id?: string | null;
      email?: string;
    };
    const rawRole = (data.role || claimRole || "GURU").toUpperCase();
    const role: AppRole =
      rawRole === "SUPER_ADMIN" ? "SUPER_ADMIN" : rawRole === "ADMIN" ? "ADMIN" : "GURU";
    return {
      role,
      schoolId: data.school_id ?? claimSchool ?? null,
      email: claimEmail || data.email || "",
    };
  }

  const rawRole = (claimRole || "GURU").toUpperCase();
  const role: AppRole =
    rawRole === "SUPER_ADMIN" ? "SUPER_ADMIN" : rawRole === "ADMIN" ? "ADMIN" : "GURU";

  return {
    role,
    schoolId: claimSchool,
    email: claimEmail,
  };
}
