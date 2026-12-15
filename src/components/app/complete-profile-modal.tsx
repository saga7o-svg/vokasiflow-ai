import { useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { UserCog } from "lucide-react";
import { toast } from "sonner";
import { listSchools, updateTeacherProfileFn } from "@/lib/api.functions";

export function CompleteProfileModal({
  me,
  onClose,
}: {
  me:
    | {
        name?: string | null;
        schoolId?: string | null;
        position?: string | null;
        phone?: string | null;
        email?: string | null;
      }
    | null
    | undefined;
  onClose: () => void;
}) {
  const queryClient = useQueryClient();
  const fetchSchools = useServerFn(listSchools);
  const updateProfile = useServerFn(updateTeacherProfileFn);

  const { data: schools } = useQuery({
    queryKey: ["schools-list"],
    queryFn: () => fetchSchools(),
  });

  const [name, setName] = useState(me?.name || "");
  const [schoolId, setSchoolId] = useState(me?.schoolId || "");
  const [position, setPosition] = useState(me?.position || "Guru Pembimbing Magang");
  const [phone, setPhone] = useState(me?.phone || "");
  const [email, setEmail] = useState(me?.email || "");
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    const selSchool = schoolId || (schools?.[0]?.id ?? "");

    if (!name.trim() || !selSchool || !position.trim() || !phone.trim() || !email.trim()) {
      setError("Semua bidang bertanda wajib diisi.");
      return;
    }

    setLoading(true);
    try {
      await updateProfile({
        data: {
          name: name.trim(),
          schoolId: selSchool,
          position: position.trim(),
          phone: phone.trim(),
          email: email.trim(),
        },
      });
      toast.success("Profil Guru berhasil dilengkapi!");
      queryClient.invalidateQueries({ queryKey: ["me"] });
      onClose();
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : "Gagal menyimpan data profil guru.";
      setError(msg);
    } finally {
      setLoading(false);
    }
  }

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="complete-profile-title"
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4 backdrop-blur-xs"
    >
      <div className="w-full max-w-md rounded-3xl border border-border bg-background p-6 shadow-2xl animate-in fade-in zoom-in duration-200">
        <div className="flex items-center gap-3 mb-4">
          <div
            aria-hidden="true"
            className="grid h-10 w-10 place-items-center rounded-2xl bg-ai-soft text-ai"
          >
            <UserCog className="h-5 w-5" />
          </div>
          <div>
            <h3 id="complete-profile-title" className="font-display text-lg font-bold">
              Lengkapi Data Profil Guru
            </h3>
            <p className="text-xs text-muted-foreground">
              Silakan lengkapi data resmi Anda untuk mulai mengelola magang siswa.
            </p>
          </div>
        </div>

        <form onSubmit={handleSubmit} className="grid gap-3 text-xs">
          <label className="grid gap-1 font-medium">
            Nama Lengkap &amp; Gelar <span className="text-destructive">*</span>
            <input
              type="text"
              required
              aria-required="true"
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder="Drs. Budi Santoso, M.Pd."
              className="rounded-xl border border-border bg-background px-3 py-2 outline-none focus:border-ai focus-visible:ring-2 focus-visible:ring-ai"
            />
          </label>

          <label className="grid gap-1 font-medium">
            Asal Sekolah Mitra <span className="text-destructive">*</span>
            <select
              required
              aria-required="true"
              value={schoolId}
              onChange={(e) => setSchoolId(e.target.value)}
              className="rounded-xl border border-border bg-background px-3 py-2 outline-none focus:border-ai focus-visible:ring-2 focus-visible:ring-ai font-medium"
            >
              <option value="">-- Pilih Sekolah Mitra --</option>
              {(schools ?? []).map((s) => (
                <option key={s.id} value={s.id}>
                  {s.name} ({s.city})
                </option>
              ))}
            </select>
          </label>

          <label className="grid gap-1 font-medium">
            Jabatan / Peran di Sekolah <span className="text-destructive">*</span>
            <input
              type="text"
              required
              aria-required="true"
              value={position}
              onChange={(e) => setPosition(e.target.value)}
              placeholder="misal: Guru Pembimbing Magang / Kaprog"
              className="rounded-xl border border-border bg-background px-3 py-2 outline-none focus:border-ai focus-visible:ring-2 focus-visible:ring-ai"
            />
          </label>

          <label className="grid gap-1 font-medium">
            Nomor Telepon (WhatsApp &amp; Telegram) <span className="text-destructive">*</span>
            <input
              type="tel"
              required
              aria-required="true"
              value={phone}
              onChange={(e) => setPhone(e.target.value)}
              placeholder="081234567890"
              className="rounded-xl border border-border bg-background px-3 py-2 outline-none focus:border-ai focus-visible:ring-2 focus-visible:ring-ai"
            />
          </label>

          <label className="grid gap-1 font-medium">
            Email Sekolah / Resmi <span className="text-destructive">*</span>
            <input
              type="email"
              required
              aria-required="true"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              placeholder="guru@smk.sch.id"
              className="rounded-xl border border-border bg-background px-3 py-2 outline-none focus:border-ai focus-visible:ring-2 focus-visible:ring-ai"
            />
          </label>

          {error ? (
            <div
              role="alert"
              aria-live="assertive"
              className="rounded-xl bg-destructive/10 p-2.5 text-xs text-destructive font-medium"
            >
              {error}
            </div>
          ) : null}

          <div className="mt-3 flex justify-end gap-2">
            <button
              type="submit"
              disabled={loading}
              className="w-full rounded-xl bg-primary px-4 py-2.5 font-bold text-primary-foreground hover:opacity-90 transition-opacity disabled:opacity-50 cursor-pointer focus-visible:ring-2 focus-visible:ring-ai"
            >
              {loading ? "Menyimpan Data..." : "Simpan Data Guru"}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
