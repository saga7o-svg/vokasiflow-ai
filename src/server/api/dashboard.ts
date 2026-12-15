import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { requireFirebaseAuth } from "@/integrations/firebase/auth-middleware";
import {
  DUMMY_COMPANIES,
  DUMMY_DASHBOARD_STATS,
  DUMMY_SCHOOLS,
  DUMMY_STUDENTS,
} from "@/lib/demo-data";
import { assertRateLimit } from "@/server/security/rate-limit.server";
import { isDemoEmail } from "./shared";
import type { CompanyQuotaDoc, EvaluationDoc, StudentDoc } from "./types";

export const getDashboard = createServerFn({ method: "GET" })
  .middleware([requireFirebaseAuth])
  .handler(async ({ context }) => {
    if (isDemoEmail(context.claims?.email)) {
      return DUMMY_DASHBOARD_STATS;
    }
    try {
      const {
        db,
        fetchAllDocs,
        queryInChunks,
        resolveCallerAccess,
        recordFirestoreReads,
        getOrFetch,
        getCachedSchools,
        getCachedCompanies,
      } = await (await import("./context.server")).getOps();
      const caller = await resolveCallerAccess(db, context.userId, context.claims);
      const cacheKey = caller.isAdmin
        ? "dashboard:admin"
        : `dashboard:guru:${caller.schoolId ?? "none"}`;

      return await getOrFetch(cacheKey, 60_000, async () => {
        let schools: Array<{ status?: string }> = [];
        let companies: Array<{ status?: string }> = [];
        let students: Array<{ id: string; status?: string; school_id?: string | null }> = [];
        let internships: Array<{
          id: string;
          status?: string;
          student_id?: string;
          start_date?: string | null;
          period?: string;
          competency?: string;
          school_id?: string | null;
        }> = [];
        let evaluations: Array<{ final_score?: number; internship_id?: string }> = [];

        if (caller.isAdmin) {
          const [scList, cpList, stList, inList, evList] = await Promise.all([
            getCachedSchools(),
            getCachedCompanies(),
            fetchAllDocs<{ status?: string; school_id?: string | null }>(db, "students"),
            fetchAllDocs<{
              status?: string;
              student_id?: string;
              start_date?: string | null;
              period?: string;
              competency?: string;
              school_id?: string | null;
            }>(db, "internships"),
            fetchAllDocs<{ final_score?: number; internship_id?: string }>(db, "evaluations"),
          ]);
          schools = scList;
          companies = cpList;
          students = stList;
          internships = inList;
          evaluations = evList;
        } else {
          const [scList, cpList] = await Promise.all([getCachedSchools(), getCachedCompanies()]);
          schools = scList;
          companies = cpList;

          if (caller.schoolId) {
            const [stuSnap, intSnap] = await Promise.all([
              db.collection("students").where("school_id", "==", caller.schoolId).get(),
              db.collection("internships").where("school_id", "==", caller.schoolId).get(),
            ]);
            recordFirestoreReads("dashboard:guruScoped", (stuSnap.size || 1) + (intSnap.size || 1));
            students = stuSnap.docs.map((d) => ({
              ...(d.data() as { status?: string; school_id?: string | null }),
              id: d.id,
            }));
            internships = intSnap.docs.map((d) => ({
              ...(d.data() as {
                status?: string;
                student_id?: string;
                start_date?: string | null;
                period?: string;
                competency?: string;
                school_id?: string | null;
              }),
              id: d.id,
            }));
            evaluations = await queryInChunks<{ final_score?: number; internship_id?: string }>(
              db,
              "evaluations",
              "internship_id",
              internships.map((i) => i.id),
            );
          }
        }

        const byStatus = (status: string) => internships.filter((i) => i.status === status).length;
        const finished = internships.filter((i) =>
          ["COMPLETED", "CANCELLED"].includes(i.status || ""),
        ).length;
        const completed = byStatus("COMPLETED");
        const scores = evaluations.map((e) => Number(e.final_score)).filter((n) => !isNaN(n));
        const placedStudents = new Set(
          internships
            .filter((i) =>
              ["SUBMITTED", "APPROVED", "ACTIVE", "COMPLETED"].includes(i.status || ""),
            )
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
          unplacedStudents: students.filter(
            (s) => s.status === "ACTIVE" && !placedStudents.has(s.id),
          ).length,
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
      });
    } catch (err) {
      console.warn("getDashboard error, returning fallback stats:", err);
      return DUMMY_DASHBOARD_STATS;
    }
  });

export const globalSearch = createServerFn({ method: "GET" })
  .middleware([requireFirebaseAuth])
  .validator((input: unknown) => z.object({ q: z.string().trim().max(80) }).parse(input))
  .handler(async ({ data, context }) => {
    assertRateLimit(`search:${context.userId}`, { maxRequests: 60, windowMs: 60_000 });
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

    const { db, resolveCallerAccess, fetchAllDocs, getCachedSchools, getCachedCompanies } = await (
      await import("./context.server")
    ).getOps();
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
      getCachedSchools(),
      getCachedCompanies(),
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
