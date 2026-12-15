import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { requireFirebaseAuth } from "@/integrations/firebase/auth-middleware";
import { DUMMY_SCHOOLS } from "@/lib/demo-data";
import { embedMetadata, extractMetadata, stripMetadata } from "@/lib/meta-serializer";
import { assertAdminCaller, assertNotDemo, getErrMsg, isDemoEmail } from "./shared";
import type { SchoolDoc } from "./types";

export const listSchools = createServerFn({ method: "GET" })
  .middleware([requireFirebaseAuth])
  .handler(async ({ context }) => {
    if (isDemoEmail(context.claims?.email)) {
      return DUMMY_SCHOOLS;
    }
    try {
      const { getCachedSchools } = await (await import("./context.server")).getOps();
      const rows = [...(await getCachedSchools())];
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
    const { db, resolveCallerAccess, writeAuditLog } = await (
      await import("./context.server")
    ).getOps();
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
    await (
      await import("./context.server")
    ).invalidateServerCaches("schools:", "dashboard:", "performance:");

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
    const { db, resolveCallerAccess, getCachedSchools, commitInBatches, writeAuditLog } = await (
      await import("./context.server")
    ).getOps();
    const caller = await resolveCallerAccess(db, context.userId, context.claims);
    assertAdminCaller(caller);

    const { schools, upsert } = data;
    const existingSchools = await getCachedSchools();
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
    await (
      await import("./context.server")
    ).invalidateServerCaches("schools:", "dashboard:", "performance:");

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
    } = await (await import("./context.server")).getOps();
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
    await (
      await import("./context.server")
    ).invalidateServerCaches("schools:", "dashboard:", "performance:");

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
    } = await (await import("./context.server")).getOps();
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
    await (
      await import("./context.server")
    ).invalidateServerCaches("schools:", "dashboard:", "performance:");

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
    await (
      await import("./context.server")
    ).invalidateServerCaches("schools:", "dashboard:", "performance:");

    return { success: true, count: ids.length };
  });
