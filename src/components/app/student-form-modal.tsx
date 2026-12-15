import { X } from "lucide-react";

interface StudentFormModalProps {
  open: boolean;
  isEditing: boolean;
  isPending: boolean;
  schools: Array<{ id: string; name: string }>;
  studentNumber: string;
  setStudentNumber: (val: string) => void;
  gender: "L" | "P";
  setGender: (val: "L" | "P") => void;
  name: string;
  setName: (val: string) => void;
  schoolId: string;
  setSchoolId: (val: string) => void;
  competency: string;
  setCompetency: (val: string) => void;
  status: string;
  setStatus: (val: string) => void;
  phone: string;
  setPhone: (val: string) => void;
  email: string;
  setEmail: (val: string) => void;
  onClose: () => void;
  onSubmit: (e: React.FormEvent) => void;
}

export function StudentFormModal({
  open,
  isEditing,
  isPending,
  schools,
  studentNumber,
  setStudentNumber,
  gender,
  setGender,
  name,
  setName,
  schoolId,
  setSchoolId,
  competency,
  setCompetency,
  status,
  setStatus,
  phone,
  setPhone,
  email,
  setEmail,
  onClose,
  onSubmit,
}: StudentFormModalProps) {
  if (!open) return null;

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/60 backdrop-blur-xs animate-in fade-in duration-150">
      <div className="w-full max-w-lg rounded-3xl border border-border bg-background p-6 shadow-2xl space-y-4">
        <div className="flex items-center justify-between border-b border-border pb-3">
          <h2 className="text-base font-bold tracking-tight text-foreground">
            {isEditing ? "Edit Data Siswa" : "Tambah Siswa Baru"}
          </h2>
          <button
            type="button"
            onClick={onClose}
            className="grid h-8 w-8 place-items-center rounded-lg hover:bg-softgray text-muted-foreground"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <form onSubmit={onSubmit} noValidate className="space-y-3.5">
          <div className="grid grid-cols-2 gap-3">
            <div className="space-y-1">
              <label className="text-xs font-semibold text-foreground">Nomor Induk (NIS) *</label>
              <input
                type="text"
                required
                value={studentNumber}
                onChange={(e) => setStudentNumber(e.target.value)}
                placeholder="Contoh: BMI-001 / 202401"
                className="w-full rounded-xl border border-border bg-background px-3.5 py-2 text-xs outline-none focus:border-ai transition-colors"
              />
            </div>
            <div className="space-y-1">
              <label className="text-xs font-semibold text-foreground">Jenis Kelamin</label>
              <select
                value={gender}
                onChange={(e) => setGender(e.target.value as "L" | "P")}
                className="w-full rounded-xl border border-border bg-background px-3.5 py-2 text-xs outline-none focus:border-ai transition-colors"
              >
                <option value="L">Laki-laki (L)</option>
                <option value="P">Perempuan (P)</option>
              </select>
            </div>
          </div>

          <div className="space-y-1">
            <label className="text-xs font-semibold text-foreground">Nama Lengkap *</label>
            <input
              type="text"
              required
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder="Nama lengkap peserta / siswa"
              className="w-full rounded-xl border border-border bg-background px-3.5 py-2 text-xs outline-none focus:border-ai transition-colors"
            />
          </div>

          <div className="space-y-1">
            <label className="text-xs font-semibold text-foreground">Asal Sekolah *</label>
            <select
              required
              value={schoolId}
              onChange={(e) => setSchoolId(e.target.value)}
              className="w-full rounded-xl border border-border bg-background px-3.5 py-2 text-xs outline-none focus:border-ai transition-colors"
            >
              <option value="" disabled>
                Pilih Sekolah Mitra
              </option>
              {schools.map((sch) => (
                <option key={sch.id} value={sch.id}>
                  {sch.name}
                </option>
              ))}
            </select>
          </div>

          <div className="grid grid-cols-2 gap-3">
            <div className="space-y-1">
              <label className="text-xs font-semibold text-foreground">Kompetensi / Kelas</label>
              <select
                value={competency}
                onChange={(e) => setCompetency(e.target.value)}
                className="w-full rounded-xl border border-border bg-background px-3.5 py-2 text-xs outline-none focus:border-ai transition-colors"
              >
                <option value="Kelas XI">Kelas XI</option>
                <option value="Kelas XII">Kelas XII</option>
                <option value="Alumni">Alumni</option>
              </select>
            </div>
            <div className="space-y-1">
              <label className="text-xs font-semibold text-foreground">Status Peserta</label>
              <select
                value={status}
                onChange={(e) => setStatus(e.target.value)}
                className="w-full rounded-xl border border-border bg-background px-3.5 py-2 text-xs outline-none focus:border-ai transition-colors"
              >
                <option value="Aktif Akademi">Aktif Akademi</option>
                <option value="Talent Pool">Talent Pool</option>
                <option value="Vokasi">Vokasi</option>
                <option value="Mundur">Mundur</option>
              </select>
            </div>
          </div>

          <div className="grid grid-cols-2 gap-3">
            <div className="space-y-1">
              <label className="text-xs font-semibold text-foreground">Nomor Telepon / WA</label>
              <input
                type="text"
                value={phone}
                onChange={(e) => setPhone(e.target.value)}
                placeholder="0812..."
                className="w-full rounded-xl border border-border bg-background px-3.5 py-2 text-xs outline-none focus:border-ai transition-colors"
              />
            </div>
            <div className="space-y-1">
              <label className="text-xs font-semibold text-foreground">Email</label>
              <input
                type="text"
                value={email}
                onChange={(e) => setEmail(e.target.value.replace(/ı/g, "i").replace(/İ/g, "I"))}
                placeholder="nama@email.com"
                className="w-full rounded-xl border border-border bg-background px-3.5 py-2 text-xs outline-none focus:border-ai transition-colors"
              />
            </div>
          </div>

          <div className="flex justify-end gap-2 pt-2 border-t border-border">
            <button
              type="button"
              onClick={onClose}
              className="rounded-xl border border-border px-4 py-2 text-xs font-semibold hover:bg-softgray transition-colors"
            >
              Batal
            </button>
            <button
              type="submit"
              disabled={isPending}
              className="rounded-xl bg-primary text-primary-foreground px-4 py-2 text-xs font-bold hover:opacity-90 disabled:opacity-50 transition-opacity"
            >
              {isPending ? "Menyimpan..." : "Simpan Siswa"}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
