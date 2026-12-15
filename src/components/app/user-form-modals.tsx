import { Check, Copy, Eye, EyeOff, Plus, X } from "lucide-react";

export interface CreatedAccountInfo {
  email: string;
  password: string;
  name: string;
  role: string;
}

export interface EditableUser {
  id: string;
  email: string;
}

interface UserCreatedCredentialsModalProps {
  info: CreatedAccountInfo | null;
  copiedKey: boolean;
  onCopy: (info: CreatedAccountInfo) => void;
  onClose: () => void;
}

export function UserCreatedCredentialsModal({
  info,
  copiedKey,
  onCopy,
  onClose,
}: UserCreatedCredentialsModalProps) {
  if (!info) return null;

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/60 backdrop-blur-xs animate-in fade-in duration-150">
      <div className="w-full max-w-md rounded-3xl border border-border bg-background shadow-2xl overflow-hidden p-6 space-y-4">
        <div className="flex items-center justify-between border-b border-border pb-3">
          <div className="flex items-center gap-2">
            <div className="grid h-8 w-8 place-items-center rounded-xl bg-emerald-500/15 text-emerald-600">
              <Check className="h-4 w-4" />
            </div>
            <h2 className="text-base font-bold text-foreground">Akun Berhasil Didaftarkan</h2>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="grid h-8 w-8 place-items-center rounded-lg hover:bg-softgray text-muted-foreground"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="rounded-2xl border border-emerald-500/20 bg-emerald-500/5 p-4 space-y-2.5">
          <p className="text-xs text-foreground font-medium">
            Akun pengguna baru telah dibuat dan langsung berstatus <strong>Aktif</strong>. Pengguna
            dapat langsung login dengan kredensial berikut:
          </p>

          <div className="bg-background/80 rounded-xl p-3 border border-border space-y-2 text-xs font-mono">
            <div className="flex items-center justify-between">
              <span className="text-muted-foreground font-sans">Nama:</span>
              <span className="font-bold text-foreground font-sans">{info.name}</span>
            </div>
            <div className="flex items-center justify-between">
              <span className="text-muted-foreground font-sans">Role:</span>
              <span className="font-bold text-primary font-sans">{info.role}</span>
            </div>
            <div className="flex items-center justify-between">
              <span className="text-muted-foreground font-sans">Email:</span>
              <span className="font-bold text-foreground">{info.email}</span>
            </div>
            <div className="flex items-center justify-between">
              <span className="text-muted-foreground font-sans">Password:</span>
              <span className="font-bold text-foreground">{info.password}</span>
            </div>
          </div>
        </div>

        <div className="flex items-center justify-end gap-2 pt-2 border-t border-border">
          <button
            type="button"
            onClick={() => onCopy(info)}
            className="inline-flex items-center gap-1.5 rounded-xl border border-border bg-secondary text-secondary-foreground px-4 py-2 text-xs font-semibold hover:bg-softgray transition-colors"
          >
            {copiedKey ? (
              <Check className="h-3.5 w-3.5 text-emerald-600" />
            ) : (
              <Copy className="h-3.5 w-3.5" />
            )}
            {copiedKey ? "Tersalin!" : "Salin Kredensial"}
          </button>
          <button
            type="button"
            onClick={onClose}
            className="rounded-xl bg-primary text-primary-foreground px-4 py-2 text-xs font-bold hover:opacity-90 transition-opacity"
          >
            Selesai
          </button>
        </div>
      </div>
    </div>
  );
}

interface CreateUserModalProps {
  open: boolean;
  isPending: boolean;
  schools: Array<{ id: string; name: string }>;
  name: string;
  setName: (val: string) => void;
  email: string;
  setEmail: (val: string) => void;
  password: string;
  setPassword: (val: string) => void;
  showPassword: boolean;
  setShowPassword: (val: boolean) => void;
  role: "ADMIN" | "GURU";
  setRole: (val: "ADMIN" | "GURU") => void;
  schoolId: string;
  setSchoolId: (val: string) => void;
  onClose: () => void;
  onSubmit: (e: React.FormEvent) => void;
}

export function CreateUserModal({
  open,
  isPending,
  schools,
  name,
  setName,
  email,
  setEmail,
  password,
  setPassword,
  showPassword,
  setShowPassword,
  role,
  setRole,
  schoolId,
  setSchoolId,
  onClose,
  onSubmit,
}: CreateUserModalProps) {
  if (!open) return null;

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/60 backdrop-blur-xs animate-in fade-in duration-150">
      <div className="w-full max-w-lg rounded-3xl border border-border bg-background shadow-2xl overflow-hidden p-6 space-y-4">
        <div className="flex items-center justify-between border-b border-border pb-3">
          <div className="flex items-center gap-2">
            <div className="grid h-8 w-8 place-items-center rounded-xl bg-primary/10 text-primary">
              <Plus className="h-4 w-4" />
            </div>
            <div>
              <h2 className="text-base font-bold text-foreground">Buat Akun Pengguna Baru</h2>
              <p className="text-[11px] text-muted-foreground">
                Daftarkan akun Administrator pusat atau Guru pembimbing sekolah
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="grid h-8 w-8 place-items-center rounded-lg hover:bg-softgray text-muted-foreground"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <form onSubmit={onSubmit} noValidate className="space-y-3.5">
          <div className="space-y-1">
            <label className="text-xs font-semibold text-foreground">Nama Lengkap *</label>
            <input
              type="text"
              required
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder="Contoh: Budi Santoso, M.Pd / Muzaki"
              className="w-full rounded-xl border border-border bg-background px-3.5 py-2 text-xs outline-none focus:border-ai transition-colors"
            />
          </div>

          <div className="space-y-1">
            <label className="text-xs font-semibold text-foreground">Email Akun *</label>
            <input
              type="email"
              required
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              placeholder="contoh@sekolah.sch.id / nama@perusahaan.com"
              className="w-full rounded-xl border border-border bg-background px-3.5 py-2 text-xs outline-none focus:border-ai transition-colors"
            />
          </div>

          <div className="space-y-1">
            <label className="text-xs font-semibold text-foreground">
              Password Awal * (Min 6 Karakter)
            </label>
            <div className="relative">
              <input
                type={showPassword ? "text" : "password"}
                required
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                placeholder="••••••••"
                className="w-full rounded-xl border border-border bg-background pl-3.5 pr-10 py-2 text-xs outline-none focus:border-ai transition-colors"
              />
              <button
                type="button"
                onClick={() => setShowPassword(!showPassword)}
                className="absolute right-3 top-1/2 -translate-y-1/2 text-muted-foreground hover:text-foreground"
                title={showPassword ? "Sembunyikan password" : "Tampilkan password"}
              >
                {showPassword ? (
                  <EyeOff className="h-3.5 w-3.5" />
                ) : (
                  <Eye className="h-3.5 w-3.5" />
                )}
              </button>
            </div>
          </div>

          <div className="space-y-1">
            <label className="text-xs font-semibold text-foreground">Peran Akun (Role) *</label>
            <select
              value={role}
              onChange={(e) => setRole(e.target.value as "ADMIN" | "GURU")}
              className="w-full rounded-xl border border-border bg-background px-3.5 py-2 text-xs outline-none focus:border-ai transition-colors"
            >
              <option value="GURU">Guru Sekolah (Pembimbing Magang)</option>
              <option value="ADMIN">Admin (Akses Wilayah / Pusat)</option>
            </select>
          </div>

          {role === "GURU" ? (
            <div className="space-y-1">
              <label className="text-xs font-semibold text-foreground">Sekolah Penugasan *</label>
              <select
                value={schoolId}
                onChange={(e) => setSchoolId(e.target.value)}
                className="w-full rounded-xl border border-border bg-background px-3.5 py-2 text-xs outline-none focus:border-ai transition-colors"
              >
                <option value="">Pilih Sekolah...</option>
                {schools.map((sc) => (
                  <option key={sc.id} value={sc.id}>
                    {sc.name}
                  </option>
                ))}
              </select>
            </div>
          ) : (
            <div className="rounded-xl border border-primary/20 bg-primary/5 p-3 text-[11px] text-muted-foreground">
              💡 <strong>Admin</strong> memiliki akses setara Super Admin ke seluruh data magang,
              siswa, sekolah, dan perusahaan tanpa terikat sekolah penugasan tertentu, namun tidak
              dapat mengelola akun pengguna.
            </div>
          )}

          <div className="flex items-center justify-end gap-2 pt-3 border-t border-border">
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
              className="rounded-xl bg-primary text-primary-foreground px-4 py-2 text-xs font-bold hover:opacity-90 transition-opacity disabled:opacity-50 flex items-center gap-1.5"
            >
              {isPending ? "Mendaftarkan..." : "Daftarkan Akun"}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}

interface EditUserModalProps {
  open: boolean;
  editingUser: EditableUser | null;
  isPending: boolean;
  schools: Array<{ id: string; name: string }>;
  editName: string;
  setEditName: (val: string) => void;
  editRole: "ADMIN" | "GURU";
  setEditRole: (val: "ADMIN" | "GURU") => void;
  editStatus: "ACTIVE" | "INACTIVE";
  setEditStatus: (val: "ACTIVE" | "INACTIVE") => void;
  editSchoolId: string | null;
  setEditSchoolId: (val: string | null) => void;
  onClose: () => void;
  onSubmit: (e: React.FormEvent) => void;
}

export function EditUserModal({
  open,
  editingUser,
  isPending,
  schools,
  editName,
  setEditName,
  editRole,
  setEditRole,
  editStatus,
  setEditStatus,
  editSchoolId,
  setEditSchoolId,
  onClose,
  onSubmit,
}: EditUserModalProps) {
  if (!open || !editingUser) return null;

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/60 backdrop-blur-xs animate-in fade-in duration-150">
      <div className="w-full max-w-md rounded-3xl border border-border bg-background shadow-2xl overflow-hidden p-6 space-y-4">
        <div className="flex items-center justify-between border-b border-border pb-3">
          <h2 className="text-base font-bold text-foreground truncate">
            Kelola Akun: {editingUser.email}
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
          <div className="space-y-1">
            <label className="text-xs font-semibold text-foreground">Nama Pengguna *</label>
            <input
              type="text"
              required
              value={editName}
              onChange={(e) => setEditName(e.target.value)}
              className="w-full rounded-xl border border-border bg-background px-3.5 py-2 text-xs outline-none focus:border-ai transition-colors"
            />
          </div>

          <div className="grid grid-cols-2 gap-3">
            <div className="space-y-1">
              <label className="text-xs font-semibold text-foreground">Peran (Role)</label>
              <select
                value={editRole}
                onChange={(e) => setEditRole(e.target.value as "ADMIN" | "GURU")}
                className="w-full rounded-xl border border-border bg-background px-3.5 py-2 text-xs outline-none focus:border-ai transition-colors"
              >
                <option value="GURU">Guru Sekolah</option>
                <option value="ADMIN">Admin</option>
              </select>
            </div>

            <div className="space-y-1">
              <label className="text-xs font-semibold text-foreground">Status Akun</label>
              <select
                value={editStatus}
                onChange={(e) => setEditStatus(e.target.value as "ACTIVE" | "INACTIVE")}
                className="w-full rounded-xl border border-border bg-background px-3.5 py-2 text-xs outline-none focus:border-ai transition-colors"
              >
                <option value="ACTIVE">Aktif (ACTIVE)</option>
                <option value="INACTIVE">Non-Aktif (INACTIVE)</option>
              </select>
            </div>
          </div>

          {editRole === "GURU" ? (
            <div className="space-y-1">
              <label className="text-xs font-semibold text-foreground">Sekolah Penugasan</label>
              <select
                value={editSchoolId || ""}
                onChange={(e) => setEditSchoolId(e.target.value || null)}
                className="w-full rounded-xl border border-border bg-background px-3.5 py-2 text-xs outline-none focus:border-ai transition-colors"
              >
                <option value="">Pilih Sekolah...</option>
                {schools.map((sc) => (
                  <option key={sc.id} value={sc.id}>
                    {sc.name}
                  </option>
                ))}
              </select>
            </div>
          ) : (
            <div className="rounded-xl border border-primary/20 bg-primary/5 p-3 text-[11px] text-muted-foreground">
              💡 <strong>Admin</strong> memiliki akses seluruh data regional tanpa ikatan sekolah
              khusus.
            </div>
          )}

          <div className="flex items-center justify-end gap-2 pt-3 border-t border-border">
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
              className="rounded-xl bg-primary text-primary-foreground px-4 py-2 text-xs font-bold hover:opacity-90 transition-opacity disabled:opacity-50"
            >
              {isPending ? "Menyimpan..." : "Simpan Perubahan"}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
