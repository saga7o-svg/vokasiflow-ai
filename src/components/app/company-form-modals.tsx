import { X } from "lucide-react";

interface CompanyFormModalProps {
  open: boolean;
  isEditing: boolean;
  isPending: boolean;
  companyName: string;
  setCompanyName: (val: string) => void;
  companyCode: string;
  setCompanyCode: (val: string) => void;
  industry: string;
  setIndustry: (val: string) => void;
  address: string;
  setAddress: (val: string) => void;
  city: string;
  setCity: (val: string) => void;
  companyStatus: "ACTIVE" | "INACTIVE";
  setCompanyStatus: (val: "ACTIVE" | "INACTIVE") => void;
  onClose: () => void;
  onSubmit: (e: React.FormEvent) => void;
}

export function CompanyFormModal({
  open,
  isEditing,
  isPending,
  companyName,
  setCompanyName,
  companyCode,
  setCompanyCode,
  industry,
  setIndustry,
  address,
  setAddress,
  city,
  setCity,
  companyStatus,
  setCompanyStatus,
  onClose,
  onSubmit,
}: CompanyFormModalProps) {
  if (!open) return null;

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/60 backdrop-blur-xs animate-in fade-in duration-150">
      <div className="w-full max-w-lg rounded-3xl border border-border bg-background p-6 shadow-2xl space-y-4">
        <div className="flex items-center justify-between border-b border-border pb-3">
          <h2 className="text-base font-bold text-foreground">
            {isEditing ? "Edit Perusahaan Mitra" : "Tambah Perusahaan Mitra Baru"}
          </h2>
          <button
            type="button"
            onClick={onClose}
            className="grid h-8 w-8 place-items-center rounded-lg hover:bg-softgray text-muted-foreground"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <form onSubmit={onSubmit} noValidate className="space-y-3">
          <div className="grid grid-cols-3 gap-3">
            <div className="col-span-2 space-y-1">
              <label className="text-xs font-semibold text-foreground">Nama Perusahaan *</label>
              <input
                type="text"
                required
                value={companyName}
                onChange={(e) => setCompanyName(e.target.value)}
                placeholder="Contoh: PT Kelola Jasa Artha"
                className="w-full rounded-xl border border-border bg-background px-3.5 py-2 text-xs outline-none focus:border-ai transition-colors"
              />
            </div>
            <div className="space-y-1">
              <label className="text-xs font-semibold text-foreground">Kode Singkat *</label>
              <input
                type="text"
                required
                value={companyCode}
                onChange={(e) => setCompanyCode(e.target.value)}
                placeholder="Contoh: KJA"
                className="w-full rounded-xl border border-border bg-background px-3.5 py-2 text-xs outline-none focus:border-ai transition-colors uppercase"
              />
            </div>
          </div>

          <div className="space-y-1">
            <label className="text-xs font-semibold text-foreground">
              Bidang / Sektor Industri
            </label>
            <input
              type="text"
              value={industry}
              onChange={(e) => setIndustry(e.target.value)}
              placeholder="Contoh: Jasa Pengelolaan Kas & Logistik Nilai Tinggi"
              className="w-full rounded-xl border border-border bg-background px-3.5 py-2 text-xs outline-none focus:border-ai transition-colors"
            />
          </div>

          <div className="space-y-1">
            <label className="text-xs font-semibold text-foreground">Alamat Kantor Pusat</label>
            <input
              type="text"
              value={address}
              onChange={(e) => setAddress(e.target.value)}
              placeholder="Alamat kantor pusat..."
              className="w-full rounded-xl border border-border bg-background px-3.5 py-2 text-xs outline-none focus:border-ai transition-colors"
            />
          </div>

          <div className="grid grid-cols-2 gap-3">
            <div className="space-y-1">
              <label className="text-xs font-semibold text-foreground">Kota / Domisili</label>
              <input
                type="text"
                value={city}
                onChange={(e) => setCity(e.target.value)}
                placeholder="Contoh: Jakarta Pusat"
                className="w-full rounded-xl border border-border bg-background px-3.5 py-2 text-xs outline-none focus:border-ai transition-colors"
              />
            </div>
            <div className="space-y-1">
              <label className="text-xs font-semibold text-foreground">Status</label>
              <select
                value={companyStatus}
                onChange={(e) => setCompanyStatus(e.target.value as "ACTIVE" | "INACTIVE")}
                className="w-full rounded-xl border border-border bg-background px-3.5 py-2 text-xs outline-none focus:border-ai transition-colors"
              >
                <option value="ACTIVE">Aktif (Menerima Magang)</option>
                <option value="INACTIVE">Nonaktif</option>
              </select>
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
              {isPending ? "Menyimpan..." : "Simpan Perusahaan"}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}

interface BranchFormModalProps {
  open: boolean;
  isEditing: boolean;
  isPending: boolean;
  companyName?: string | undefined;
  branchName: string;
  setBranchName: (val: string) => void;
  branchAddress: string;
  setBranchAddress: (val: string) => void;
  branchCity: string;
  setBranchCity: (val: string) => void;
  onClose: () => void;
  onSubmit: (e: React.FormEvent) => void;
}

export function BranchFormModal({
  open,
  isEditing,
  isPending,
  companyName,
  branchName,
  setBranchName,
  branchAddress,
  setBranchAddress,
  branchCity,
  setBranchCity,
  onClose,
  onSubmit,
}: BranchFormModalProps) {
  if (!open) return null;

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/60 backdrop-blur-xs animate-in fade-in duration-150">
      <div className="w-full max-w-lg rounded-3xl border border-border bg-background p-6 shadow-2xl space-y-4">
        <div className="flex items-center justify-between border-b border-border pb-3">
          <div>
            <h2 className="text-base font-bold text-foreground">
              {isEditing ? "Edit Cabang PKT" : "Tambah Cabang PKT Baru"}
            </h2>
            <p className="text-xs text-muted-foreground">{companyName}</p>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="grid h-8 w-8 place-items-center rounded-lg hover:bg-softgray text-muted-foreground"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <form onSubmit={onSubmit} noValidate className="space-y-3">
          <div className="space-y-1">
            <label className="text-xs font-semibold text-foreground">Nama Cabang PKT *</label>
            <input
              type="text"
              required
              value={branchName}
              onChange={(e) => setBranchName(e.target.value)}
              placeholder="Contoh: KJA - JAKARTA / ACS - BANDUNG"
              className="w-full rounded-xl border border-border bg-background px-3.5 py-2 text-xs outline-none focus:border-ai transition-colors font-mono font-semibold"
            />
            <p className="text-[10px] text-muted-foreground">
              Format ini terhubung otomatis dengan kolom Target PKT pada Data Peserta Magang.
            </p>
          </div>

          <div className="space-y-1">
            <label className="text-xs font-semibold text-foreground">Alamat Lengkap Cabang *</label>
            <textarea
              rows={3}
              required
              value={branchAddress}
              onChange={(e) => setBranchAddress(e.target.value)}
              placeholder="JL.Cideng Raya No.139, Kec, Kedawung, Kab, Cirebon..."
              className="w-full rounded-xl border border-border bg-background px-3.5 py-2 text-xs outline-none focus:border-ai transition-colors resize-none"
            />
          </div>

          <div className="space-y-1">
            <label className="text-xs font-semibold text-foreground">Kota / Kabupaten</label>
            <input
              type="text"
              value={branchCity}
              onChange={(e) => setBranchCity(e.target.value)}
              placeholder="Contoh: Kota Bandung / Jakarta Pusat"
              className="w-full rounded-xl border border-border bg-background px-3.5 py-2 text-xs outline-none focus:border-ai transition-colors"
            />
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
              {isPending ? "Menyimpan..." : "Simpan Cabang"}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
