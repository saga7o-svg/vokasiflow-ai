import { X } from "lucide-react";

interface InternshipFormModalProps {
  open: boolean;
  isEditing: boolean;
  isPending: boolean;
  batchNo: string;
  setBatchNo: (val: string) => void;
  trainingCenter: string;
  setTrainingCenter: (val: string) => void;
  studentName: string;
  setStudentName: (val: string) => void;
  mentor: string;
  setMentor: (val: string) => void;
  city: string;
  setCity: (val: string) => void;
  drivingSkill: string;
  setDrivingSkill: (val: string) => void;
  studentStatus: string;
  setStudentStatus: (val: string) => void;
  targetPkt: string;
  setTargetPkt: (val: string) => void;
  jobdesk: string;
  setJobdesk: (val: string) => void;
  placementMonth: string;
  setPlacementMonth: (val: string) => void;
  email: string;
  setEmail: (val: string) => void;
  phone: string;
  setPhone: (val: string) => void;
  internshipStatus: string;
  setInternshipStatus: (val: string) => void;
  onClose: () => void;
  onSubmit: (e: React.FormEvent) => void;
}

export function InternshipFormModal({
  open,
  isEditing,
  isPending,
  batchNo,
  setBatchNo,
  trainingCenter,
  setTrainingCenter,
  studentName,
  setStudentName,
  mentor,
  setMentor,
  city,
  setCity,
  drivingSkill,
  setDrivingSkill,
  studentStatus,
  setStudentStatus,
  targetPkt,
  setTargetPkt,
  jobdesk,
  setJobdesk,
  placementMonth,
  setPlacementMonth,
  email,
  setEmail,
  phone,
  setPhone,
  internshipStatus,
  setInternshipStatus,
  onClose,
  onSubmit,
}: InternshipFormModalProps) {
  if (!open) return null;

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/60 backdrop-blur-xs animate-in fade-in duration-150">
      <div className="w-full max-w-2xl rounded-3xl border border-border bg-background p-6 shadow-2xl space-y-4 max-h-[90vh] overflow-y-auto">
        <div className="flex items-center justify-between border-b border-border pb-3">
          <h2 className="text-base font-bold tracking-tight text-foreground">
            {isEditing ? "Edit Data Peserta Magang" : "Tambah Peserta Magang Baru"}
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
              <label className="text-xs font-semibold text-foreground">Batch No *</label>
              <input
                type="text"
                required
                value={batchNo}
                onChange={(e) => setBatchNo(e.target.value)}
                placeholder="Contoh: Intra 3 / Intra 4 / 47"
                className="w-full rounded-xl border border-border bg-background px-3.5 py-2 text-xs outline-none focus:border-ai transition-colors"
              />
            </div>
            <div className="space-y-1">
              <label className="text-xs font-semibold text-foreground">
                Training Center (Sekolah) *
              </label>
              <input
                type="text"
                required
                value={trainingCenter}
                onChange={(e) => setTrainingCenter(e.target.value)}
                placeholder="Contoh: SMK Negeri 1 Gorontalo"
                className="w-full rounded-xl border border-border bg-background px-3.5 py-2 text-xs outline-none focus:border-ai transition-colors"
              />
            </div>
          </div>

          <div className="grid grid-cols-2 gap-3">
            <div className="space-y-1">
              <label className="text-xs font-semibold text-foreground">Nama Peserta *</label>
              <input
                type="text"
                required
                value={studentName}
                onChange={(e) => setStudentName(e.target.value)}
                placeholder="Nama lengkap peserta magang"
                className="w-full rounded-xl border border-border bg-background px-3.5 py-2 text-xs outline-none focus:border-ai transition-colors"
              />
            </div>
            <div className="space-y-1">
              <label className="text-xs font-semibold text-foreground">Pendamping</label>
              <input
                type="text"
                value={mentor}
                onChange={(e) => setMentor(e.target.value)}
                placeholder="Contoh: Aldi / Richie"
                className="w-full rounded-xl border border-border bg-background px-3.5 py-2 text-xs outline-none focus:border-ai transition-colors"
              />
            </div>
          </div>

          <div className="grid grid-cols-3 gap-3">
            <div className="space-y-1">
              <label className="text-xs font-semibold text-foreground">Kabupaten / Domisili</label>
              <input
                type="text"
                value={city}
                onChange={(e) => setCity(e.target.value)}
                placeholder="Contoh: Kota Gorontalo"
                className="w-full rounded-xl border border-border bg-background px-3.5 py-2 text-xs outline-none focus:border-ai transition-colors"
              />
            </div>
            <div className="space-y-1">
              <label className="text-xs font-semibold text-foreground">Kemampuan Mengemudi</label>
              <input
                type="text"
                value={drivingSkill}
                onChange={(e) => setDrivingSkill(e.target.value)}
                placeholder="Siswa Aktif / Bisa R4 / SIM C"
                className="w-full rounded-xl border border-border bg-background px-3.5 py-2 text-xs outline-none focus:border-ai transition-colors"
              />
            </div>
            <div className="space-y-1">
              <label className="text-xs font-semibold text-foreground">Status Siswa</label>
              <select
                value={studentStatus}
                onChange={(e) => setStudentStatus(e.target.value)}
                className="w-full rounded-xl border border-border bg-background px-3.5 py-2 text-xs outline-none focus:border-ai transition-colors"
              >
                <option value="Siswa Aktif">Siswa Aktif</option>
                <option value="Kelas XI">Kelas XI</option>
                <option value="Kelas XII">Kelas XII</option>
                <option value="Alumni">Alumni</option>
              </select>
            </div>
          </div>

          <div className="grid grid-cols-3 gap-3">
            <div className="space-y-1">
              <label className="text-xs font-semibold text-foreground">Target PKT *</label>
              <input
                type="text"
                required
                value={targetPkt}
                onChange={(e) => setTargetPkt(e.target.value)}
                placeholder="Contoh: SSI - Palu / AND - Bali"
                className="w-full rounded-xl border border-border bg-background px-3.5 py-2 text-xs outline-none focus:border-ai transition-colors"
              />
            </div>
            <div className="space-y-1">
              <label className="text-xs font-semibold text-foreground">Jobdesk</label>
              <input
                type="text"
                value={jobdesk}
                onChange={(e) => setJobdesk(e.target.value)}
                placeholder="Contoh: CPC / ATM / FLM"
                className="w-full rounded-xl border border-border bg-background px-3.5 py-2 text-xs outline-none focus:border-ai transition-colors"
              />
            </div>
            <div className="space-y-1">
              <label className="text-xs font-semibold text-foreground">Bulan Penempatan</label>
              <input
                type="text"
                value={placementMonth}
                onChange={(e) => setPlacementMonth(e.target.value)}
                placeholder="Contoh: 02 Januari 2025"
                className="w-full rounded-xl border border-border bg-background px-3.5 py-2 text-xs outline-none focus:border-ai transition-colors"
              />
            </div>
          </div>

          <div className="grid grid-cols-3 gap-3">
            <div className="space-y-1">
              <label className="text-xs font-semibold text-foreground">Email</label>
              <input
                type="text"
                value={email}
                onChange={(e) => setEmail(e.target.value.replace(/ı/g, "i").replace(/İ/g, "I"))}
                placeholder="peserta@email.com"
                className="w-full rounded-xl border border-border bg-background px-3.5 py-2 text-xs outline-none focus:border-ai transition-colors"
              />
            </div>
            <div className="space-y-1">
              <label className="text-xs font-semibold text-foreground">Nomor WA</label>
              <input
                type="text"
                value={phone}
                onChange={(e) => setPhone(e.target.value)}
                placeholder="0813..."
                className="w-full rounded-xl border border-border bg-background px-3.5 py-2 text-xs outline-none focus:border-ai transition-colors"
              />
            </div>
            <div className="space-y-1">
              <label className="text-xs font-semibold text-foreground">Status Magang</label>
              <select
                value={internshipStatus}
                onChange={(e) => setInternshipStatus(e.target.value)}
                className="w-full rounded-xl border border-border bg-background px-3.5 py-2 text-xs outline-none focus:border-ai transition-colors"
              >
                <option value="Peserta Baru">Peserta Baru</option>
                <option value="Peserta Pengganti">Peserta Pengganti</option>
                <option value="Aktif Magang">Aktif Magang</option>
                <option value="Selesai">Selesai</option>
                <option value="Mundur">Mundur</option>
              </select>
            </div>
          </div>

          <div className="flex justify-end gap-2 pt-3 border-t border-border">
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
              className="rounded-xl bg-primary text-primary-foreground px-5 py-2 text-xs font-bold hover:opacity-90 disabled:opacity-50 transition-opacity"
            >
              {isPending ? "Menyimpan..." : "Simpan Peserta Magang"}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
