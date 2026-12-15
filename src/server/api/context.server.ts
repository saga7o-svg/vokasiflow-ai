import { getAdminDb, getAdminAuth } from "@/integrations/firebase/admin.server";
import * as ops from "@/integrations/firebase/firestore-ops.server";
import * as helpers from "@/integrations/firebase/firestore-helpers";
import * as cache from "@/server/cache/ttl-cache.server";
import { extractMetadata, stripMetadata } from "@/lib/meta-serializer";
import { normalizeInternshipStatus } from "./shared";
import type { CompanyDoc, EvaluationDoc, InternshipListItem, SchoolDoc, StudentDoc } from "./types";

export const REF_CACHE_TTL_MS = 3 * 60_000;

export async function invalidateServerCaches(...prefixes: string[]): Promise<void> {
  for (const p of prefixes) {
    cache.invalidateCache(p);
  }
}

export async function getOps() {
  const db = getAdminDb();
  const getCachedSchools = () =>
    cache.getOrFetch("schools:all", REF_CACHE_TTL_MS, () =>
      ops.fetchAllDocs<Omit<SchoolDoc, "id">>(db, "schools"),
    );
  const getCachedCompanies = () =>
    cache.getOrFetch("companies:all", REF_CACHE_TTL_MS, () =>
      ops.fetchAllDocs<Omit<CompanyDoc, "id">>(db, "companies"),
    );
  return {
    db,
    adminAuth: getAdminAuth(),
    ...ops,
    ...helpers,
    ...cache,
    getCachedSchools,
    getCachedCompanies,
  };
}

export async function hydrateInternshipItems(
  db: FirebaseFirestore.Firestore,
  ops: Awaited<ReturnType<typeof getOps>>,
  internships: Array<Record<string, unknown> & { id: string }>,
  evalFetchMode: "all" | "chunks" | "none",
): Promise<InternshipListItem[]> {
  if (internships.length === 0) return [];

  const studentIds = internships
    .map((i) => i["student_id"] as string | undefined)
    .filter((v): v is string => Boolean(v));
  const internshipIds = internships.map((i) => i.id);

  const [studentMap, cachedSchools, cachedCompanies, evalRows] = await Promise.all([
    ops.fetchDocsByIds<Record<string, unknown>>(db, "students", studentIds),
    ops.getCachedSchools(),
    ops.getCachedCompanies(),
    evalFetchMode === "all"
      ? ops.fetchAllDocs<Record<string, unknown>>(db, "evaluations")
      : evalFetchMode === "chunks"
        ? ops.queryInChunks<Record<string, unknown>>(
            db,
            "evaluations",
            "internship_id",
            internshipIds,
          )
        : Promise.resolve([] as Array<Record<string, unknown> & { id: string }>),
  ]);

  const schoolMap = new Map(cachedSchools.map((s) => [s.id, s]));
  const companyMap = new Map(cachedCompanies.map((c) => [c.id, c]));
  const evalMap = new Map<string, Record<string, unknown> & { id: string }>();
  for (const ev of evalRows) {
    const key = typeof ev["internship_id"] === "string" ? ev["internship_id"] : ev.id;
    evalMap.set(key, ev);
  }

  return internships.map((item): InternshipListItem => {
    const stu = item["student_id"] ? studentMap.get(String(item["student_id"])) : undefined;
    const sch = item["school_id"] ? schoolMap.get(String(item["school_id"])) : undefined;
    const comp = item["company_id"] ? companyMap.get(String(item["company_id"])) : undefined;
    const ev = evalMap.get(item.id);

    const approval_note = (item["approval_note"] as string | null) ?? null;
    const competency = String(item["competency"] ?? "");
    const start_date = (item["start_date"] as string | null) ?? null;
    const status = String(item["status"] ?? "SUBMITTED");

    let batch_no = "Intra 3";
    let training_center = sch?.name || "-";
    let student_name = (stu?.["name"] as string | null) || "-";
    let mentor: string | null = null;
    let city = sch?.city || null;
    let driving_skill = "Siswa Aktif";
    let student_status = (stu?.["competency"] as string | null) || "Kelas XII";
    let target_pkt = comp?.name || "SSI - Pusat";
    let jobdesk = competency || "CPC";
    let placement_month = start_date || "02 Januari 2025";
    let email = (stu?.["email"] as string | null) ?? null;
    let phone = (stu?.["phone"] as string | null) ?? null;
    let internship_status =
      status === "ACTIVE" ? "Peserta Baru" : status === "COMPLETED" ? "Selesai" : "Peserta Baru";

    const note = approval_note || "";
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
      id: item.id,
      student_id: String(item["student_id"] ?? ""),
      company_id: String(item["company_id"] ?? ""),
      school_id: String(item["school_id"] ?? ""),
      competency,
      status,
      period: (item["period"] as string | null) ?? null,
      start_date,
      end_date: (item["end_date"] as string | null) ?? null,
      approval_note,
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
            name: sch.name ?? null,
            city: sch.city ?? null,
            school_code: sch.school_code ?? null,
          }
        : null,
      companies: comp
        ? {
            id: comp.id,
            name: comp.name ?? null,
            city: comp.city ?? null,
          }
        : null,
      evaluations: ev ? { final_score: Number(ev["final_score"] ?? 0) } : null,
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
}
