import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { requireFirebaseAuth } from "@/integrations/firebase/auth-middleware";
import { DUMMY_COMPANIES, DUMMY_INTERNSHIPS } from "@/lib/demo-data";
import { embedMetadata, extractMetadata, stripMetadata } from "@/lib/meta-serializer";
import {
  assertAdminCaller,
  assertNotDemo,
  cleanCompanyKey,
  findMatchingCompanyId,
  getErrMsg,
  isDemoEmail,
} from "./shared";
import type { CompanyBranchDoc, CompanyDoc, CompanyQuotaDoc } from "./types";

export const listCompanies = createServerFn({ method: "GET" })
  .middleware([requireFirebaseAuth])
  .handler(async ({ context }) => {
    const buildDemoFallback = () => {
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
    };

    if (isDemoEmail(context.claims?.email)) {
      return buildDemoFallback();
    }

    try {
      const { db, fetchAllDocs, getOrFetch, getCachedCompanies } = await (
        await import("./context.server")
      ).getOps();
      return await getOrFetch("companies:enriched", 120_000, async () => {
        const [cachedCompanies, rawQuotas, rawInternships] = await Promise.all([
          getCachedCompanies(),
          fetchAllDocs<Omit<CompanyQuotaDoc, "id">>(db, "company_quotas"),
          fetchAllDocs<{
            company_id?: string | null;
            approval_note?: string | null;
            competency?: string;
            status?: string;
          }>(db, "internships"),
        ]);
        const rawCompanies = [...cachedCompanies];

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
    } catch (err) {
      console.warn("listCompanies query fallback:", err);
      return buildDemoFallback();
    }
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
    const { db, resolveCallerAccess, writeAuditLog } = await (
      await import("./context.server")
    ).getOps();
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
    await (
      await import("./context.server")
    ).invalidateServerCaches("companies:", "dashboard:", "forecast:");
    return { ok: true };
  });

export const deleteCompany = createServerFn({ method: "POST" })
  .middleware([requireFirebaseAuth])
  .validator((input: unknown) => z.object({ id: z.string().min(1) }).parse(input))
  .handler(async ({ data, context }) => {
    assertNotDemo(context);
    const { db, resolveCallerAccess, commitInBatches, writeAuditLog } = await (
      await import("./context.server")
    ).getOps();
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
    await (
      await import("./context.server")
    ).invalidateServerCaches("companies:", "dashboard:", "forecast:");

    return { ok: true };
  });

export const bulkDeleteCompanies = createServerFn({ method: "POST" })
  .middleware([requireFirebaseAuth])
  .validator((input: unknown) => z.object({ ids: z.array(z.string().min(1)).min(1) }).parse(input))
  .handler(async ({ data, context }) => {
    assertNotDemo(context);
    const { db, resolveCallerAccess, queryInChunks, commitInBatches, writeAuditLog } = await (
      await import("./context.server")
    ).getOps();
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
    await (
      await import("./context.server")
    ).invalidateServerCaches("companies:", "dashboard:", "forecast:");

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
    const { db, resolveCallerAccess, commitInBatches, writeAuditLog } = await (
      await import("./context.server")
    ).getOps();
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
    await (
      await import("./context.server")
    ).invalidateServerCaches("companies:", "dashboard:", "forecast:");

    return { ok: true, count: ids.length };
  });

export const clearAllCompanies = createServerFn({ method: "POST" })
  .middleware([requireFirebaseAuth])
  .handler(async ({ context }) => {
    assertNotDemo(context);
    const { db, resolveCallerAccess, fetchAllDocs, commitInBatches, writeAuditLog } = await (
      await import("./context.server")
    ).getOps();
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
    await (
      await import("./context.server")
    ).invalidateServerCaches("companies:", "dashboard:", "forecast:");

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
    const { db, resolveCallerAccess } = await (await import("./context.server")).getOps();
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
    await (
      await import("./context.server")
    ).invalidateServerCaches("companies:", "dashboard:", "forecast:");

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
    const { db, resolveCallerAccess } = await (await import("./context.server")).getOps();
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
    await (
      await import("./context.server")
    ).invalidateServerCaches("companies:", "dashboard:", "forecast:");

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
    const { db, resolveCallerAccess, fetchAllDocs, commitInBatches, writeAuditLog } = await (
      await import("./context.server")
    ).getOps();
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
    await (
      await import("./context.server")
    ).invalidateServerCaches("companies:", "dashboard:", "forecast:");

    return { success: true, count: processedCount };
  });

export const seedDefaultCompaniesAndBranches = createServerFn({ method: "POST" })
  .middleware([requireFirebaseAuth])
  .handler(async ({ context }) => {
    assertNotDemo(context);
    const { db, resolveCallerAccess, fetchAllDocs } = await (
      await import("./context.server")
    ).getOps();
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

    await (
      await import("./context.server")
    ).invalidateServerCaches("companies:", "dashboard:", "forecast:");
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
    const { db, resolveCallerAccess, quotaDocId } = await (
      await import("./context.server")
    ).getOps();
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
    await (
      await import("./context.server")
    ).invalidateServerCaches("companies:", "dashboard:", "forecast:");

    return { ok: true };
  });
