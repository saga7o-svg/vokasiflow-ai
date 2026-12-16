import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { requireFirebaseAuth } from "@/integrations/firebase/auth-middleware";
import { DUMMY_COMPANIES, DUMMY_SCHOOLS, DUMMY_STUDENTS } from "@/lib/demo-data";
import { extractMetadata } from "@/lib/meta-serializer";
import { assertRateLimit } from "@/server/security/rate-limit.server";
import { isDemoEmail } from "./shared";

const AI_WINDOW_MS = 10 * 60_000;

export const analyzeCurriculumFn = createServerFn({ method: "POST" })
  .middleware([requireFirebaseAuth])
  .validator((input: unknown) =>
    z
      .object({
        schoolId: z.string().min(1).max(100).optional(),
        competency: z.string().trim().min(2).max(200),
      })
      .parse(input),
  )
  .handler(async ({ data, context }) => {
    const isDemo = isDemoEmail(context.claims?.email);
    assertRateLimit(`ai:curriculum:${context.userId}`, {
      maxRequests: isDemo ? 3 : 10,
      windowMs: AI_WINDOW_MS,
    });
    const { db, fetchDocsByIds } = await (await import("./context.server")).getOps();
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

    return (await import("@/lib/gemini")).analyzeCurriculumWithGemini({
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
        companyId: z.string().min(1).max(100),
        branchId: z.string().max(100).optional(),
        branchName: z.string().max(200).optional(),
        branchCity: z.string().max(200).optional(),
        branchAddress: z.string().max(500).optional(),
        requiredCompetency: z.string().trim().max(200).optional(),
      })
      .parse(input),
  )
  .handler(async ({ data, context }) => {
    const isDemo = isDemoEmail(context.claims?.email);
    assertRateLimit(`ai:nearest:${context.userId}`, {
      maxRequests: isDemo ? 3 : 10,
      windowMs: AI_WINDOW_MS,
    });
    const { db, getCachedSchools } = await (await import("./context.server")).getOps();

    type BranchCandidate = {
      id: string;
      branch_name: string;
      address: string;
      city?: string | null;
      province?: string | null;
    };

    let company: {
      id: string;
      name: string;
      address: string | null;
      city: string | null;
      province: string | null;
      industry: string | null;
      company_code: string | null;
    } | null = null;
    let branches: BranchCandidate[] = [];
    let allSchools: Array<{
      id: string;
      name: string;
      address?: string | null;
      city?: string | null;
      province?: string | null;
      status?: string;
    }> = [];

    if (isDemo || data.companyId.startsWith("demo-")) {
      const dummyComp = DUMMY_COMPANIES.find((c) => c.id === data.companyId) ?? DUMMY_COMPANIES[0];
      if (dummyComp) {
        company = {
          id: dummyComp.id,
          name: dummyComp.name,
          address: dummyComp.address ?? null,
          city: dummyComp.city ?? null,
          province: dummyComp.province ?? null,
          industry: dummyComp.industry ?? null,
          company_code: dummyComp.company_code ?? null,
        };
        branches = (dummyComp.branches ?? []).map((b) => ({
          id: b.id,
          branch_name: b.branch_name,
          address: b.address,
          city: b.city ?? null,
          province: null,
        }));
      }
      allSchools = DUMMY_SCHOOLS;
    } else {
      try {
        const [compSnap, cachedSchools] = await Promise.all([
          db.collection("companies").doc(data.companyId).get(),
          getCachedSchools(),
        ]);
        if (compSnap.exists) {
          const compData = compSnap.data() as {
            name: string;
            address?: string | null;
            city?: string | null;
            province?: string | null;
            industry?: string | null;
            company_code?: string | null;
          };
          company = {
            id: compSnap.id,
            name: compData.name,
            address: compData.address ?? null,
            city: compData.city ?? null,
            province: compData.province ?? null,
            industry: compData.industry ?? null,
            company_code: compData.company_code ?? null,
          };
        }
        allSchools = cachedSchools;
      } catch (err) {
        console.warn("getNearestSchoolsRecommendationFn Firestore fallback:", err);
      }

      if (allSchools.length === 0) {
        allSchools = DUMMY_SCHOOLS;
      }
    }

    if (!company) {
      const dummyComp = DUMMY_COMPANIES.find((c) => c.id === data.companyId) ?? DUMMY_COMPANIES[0];
      company = {
        id: data.companyId,
        name: data.branchName || dummyComp?.name || "Perusahaan Mitra PKT",
        address: data.branchAddress || dummyComp?.address || null,
        city: data.branchCity || dummyComp?.city || null,
        province: dummyComp?.province ?? null,
        industry: dummyComp?.industry ?? null,
        company_code: dummyComp?.company_code ?? null,
      };
    }

    const schools = allSchools.filter((s) => (s.status ?? "ACTIVE") === "ACTIVE");

    const { cleanText: cleanAddress, metadata: meta } = extractMetadata<{
      branches?: BranchCandidate[];
    }>(company.address);

    if (branches.length === 0 && Array.isArray(meta?.branches)) {
      branches = meta.branches;
    }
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

    const recommendations = await (
      await import("@/lib/gemini")
    ).recommendNearestSchoolsWithGemini({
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
  .middleware([requireFirebaseAuth])
  .validator((input: unknown) =>
    z
      .object({
        origin: z.string().trim().min(2).max(300),
        destination: z.string().trim().min(2).max(300),
      })
      .parse(input),
  )
  .handler(async ({ data, context }) => {
    const isDemo = isDemoEmail(context.claims?.email);
    assertRateLimit(`maps:route:${context.userId}`, {
      maxRequests: isDemo ? 10 : 30,
      windowMs: AI_WINDOW_MS,
    });
    const key = process.env["GOOGLE_MAPS_API_KEY"] || process.env["VITE_GOOGLE_MAPS_API_KEY"] || "";
    if (!key) {
      return { points: [], distanceKm: null, durationText: null };
    }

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
        companyName: z.string().trim().min(2).max(200),
        requirementNote: z.string().trim().min(2).max(1000),
        competency: z.string().trim().max(200).optional(),
        specialSkillFilter: z.string().trim().max(200).optional(),
      })
      .parse(input),
  )
  .handler(async ({ data, context }) => {
    const isDemo = isDemoEmail(context.claims?.email);
    assertRateLimit(`ai:matching:${context.userId}`, {
      maxRequests: isDemo ? 3 : 10,
      windowMs: AI_WINDOW_MS,
    });
    const { db, resolveCallerAccess, fetchDocsByIds } = await (
      await import("./context.server")
    ).getOps();

    let rawStudents: Array<{
      id: string;
      name?: string;
      competency?: string;
      school_id?: string | null;
      schoolNameOverride?: string;
    }> = [];
    let schoolMap = new Map<string, { name?: string }>();

    if (isDemo) {
      rawStudents = DUMMY_STUDENTS.filter((s) => s.status === "ACTIVE").map((s) => ({
        id: s.id,
        name: s.name,
        competency: s.competency,
        school_id: s.school_id,
        schoolNameOverride: s.schools?.name,
      }));
      schoolMap = new Map(DUMMY_SCHOOLS.map((s) => [s.id, { name: s.name }]));
    } else {
      try {
        const caller = await resolveCallerAccess(db, context.userId, context.claims);

        let q: FirebaseFirestore.Query = db.collection("students").where("status", "==", "ACTIVE");
        if (!caller.isAdmin && caller.schoolId) {
          q = q.where("school_id", "==", caller.schoolId);
        }
        if (data.competency) {
          q = q.where("competency", "==", data.competency);
        }

        const snap = await q.limit(15).get();
        rawStudents = snap.docs.map((d) => ({
          ...(d.data() as { name?: string; competency?: string; school_id?: string | null }),
          id: d.id,
        }));

        schoolMap = await fetchDocsByIds<{ name?: string }>(
          db,
          "schools",
          rawStudents.map((s) => s.school_id).filter((id): id is string => Boolean(id)),
        );
      } catch (err) {
        console.warn("getSpecialSkillsStudentMatchingFn Firestore fallback:", err);
        rawStudents = DUMMY_STUDENTS.filter((s) => s.status === "ACTIVE").map((s) => ({
          id: s.id,
          name: s.name,
          competency: s.competency,
          school_id: s.school_id,
          schoolNameOverride: s.schools?.name,
        }));
        schoolMap = new Map(DUMMY_SCHOOLS.map((s) => [s.id, { name: s.name }]));
      }
    }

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
          s.schoolNameOverride ||
          (s.school_id ? schoolMap.get(s.school_id)?.name : undefined) ||
          "SMK Negeri Vokasi",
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

    return (await import("@/lib/gemini")).matchSpecialSkillsStudentsWithGemini({
      companyName: data.companyName,
      companyRequirementNote: data.requirementNote,
      ...(data.competency ? { targetCompetency: data.competency } : {}),
      students: filteredList,
    });
  });
