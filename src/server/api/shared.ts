export function getErrMsg(err: unknown, fallback = "Silakan coba lagi."): string {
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

export function getErrCode(err: unknown): string | undefined {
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

export function assertNotDemo(context: { claims?: { email?: string } }) {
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

export function assertAdminCaller(caller: { isAdmin: boolean }): void {
  if (!caller.isAdmin) {
    throw new Error("Akses Ditolak: Tindakan ini memerlukan hak akses Administrator.");
  }
}

export function assertSuperAdminCaller(caller: { isSuperAdmin: boolean }): void {
  if (!caller.isSuperAdmin) {
    throw new Error(
      "Akses Ditolak: Fitur Manajemen User hanya dapat diakses oleh Super Administrator.",
    );
  }
}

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
