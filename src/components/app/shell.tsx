import { useState, useEffect, useRef, type ReactNode } from "react";
import { Link, useNavigate, useRouterState } from "@tanstack/react-router";
import { useQueryClient } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { Menu, X, LogOut, Search, AlertTriangle } from "lucide-react";
import { signOut as firebaseSignOut } from "firebase/auth";
import { getFirebaseAuth } from "@/integrations/firebase/client";
import { updateTeacherProfileFn } from "@/lib/api.functions";
import { useMe } from "@/hooks/use-me";
import { cn } from "@/lib/utils";
import { toast } from "sonner";
import { adminNav, guruNav } from "./navigation";
import { CompleteProfileModal } from "./complete-profile-modal";
import { GlobalSearchModal } from "./global-search-modal";

export { Card, Kpi, StatusBadge, EmptyState, Loading } from "./ui-primitives";
export { CompleteProfileModal } from "./complete-profile-modal";

export function AppShell({
  children,
  title,
  actions,
}: {
  children: ReactNode;
  title: string;
  actions?: ReactNode;
}) {
  const { data: me } = useMe();
  const [open, setOpen] = useState(false);
  const [searchOpen, setSearchOpen] = useState(false);
  const [userMenuOpen, setUserMenuOpen] = useState(false);
  const [showCompleteProfileModal, setShowCompleteProfileModal] = useState(false);
  const pendingSyncedRef = useRef(false);
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const pathname = useRouterState({ select: (s) => s.location.pathname });

  const isSuperAdmin = me?.role === "SUPER_ADMIN" || Boolean(me?.isSuperAdmin);
  const isAdmin = me?.role === "ADMIN" || isSuperAdmin;
  const nav = isAdmin ? adminNav.filter((item) => !item.superAdminOnly || isSuperAdmin) : guruNav;

  const updateProfile = useServerFn(updateTeacherProfileFn);

  const isProfileIncomplete =
    me?.role === "GURU" && me?.email !== "guru@example.com" && (!me?.phone || !me?.position);

  useEffect(() => {
    if (isProfileIncomplete) {
      setShowCompleteProfileModal(true);
    }
  }, [isProfileIncomplete]);

  useEffect(() => {
    if (typeof window !== "undefined" && me?.id && !pendingSyncedRef.current) {
      const pendingRaw = sessionStorage.getItem("pending_teacher_profile");
      if (pendingRaw) {
        pendingSyncedRef.current = true;
        try {
          const pending = JSON.parse(pendingRaw);
          sessionStorage.removeItem("pending_teacher_profile");
          updateProfile({
            data: {
              name: pending.name,
              schoolId: pending.school_id,
              position: pending.position,
              phone: pending.phone,
              email: pending.email,
            },
          }).then(() => {
            queryClient.invalidateQueries({ queryKey: ["me"] });
            toast.success("Pendaftaran akun guru dengan Google berhasil!");
          });
        } catch (e) {
          console.warn("Failed parsing pending profile:", e);
        }
      }
    }
  }, [me?.id, queryClient, updateProfile]);

  // Global accessibility keyboard handlers (Escape to close modals/menus, Cmd+K / Ctrl+K to search)
  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "k") {
        e.preventDefault();
        setSearchOpen((prev) => !prev);
      } else if (e.key === "Escape") {
        if (searchOpen) setSearchOpen(false);
        if (userMenuOpen) setUserMenuOpen(false);
        if (open) setOpen(false);
      }
    };
    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [searchOpen, userMenuOpen, open]);

  async function signOut() {
    await queryClient.cancelQueries();
    queryClient.clear();
    await firebaseSignOut(getFirebaseAuth());
    navigate({ to: "/auth", search: { mode: "login" }, replace: true });
  }

  return (
    <div className="min-h-screen bg-offwhite text-foreground flex flex-col">
      <a href="#main-content" className="skip-link">
        Lewati ke konten utama
      </a>
      <div className="flex flex-1">
        {/* Sidebar */}
        <aside
          aria-label="Navigasi Menu Utama"
          className={cn(
            "fixed inset-y-0 left-0 z-40 w-64 border-r border-border bg-background flex flex-col p-4 transition-transform duration-200 lg:static lg:translate-x-0",
            open ? "translate-x-0 shadow-xl" : "-translate-x-full",
          )}
        >
          {/* Brand Header */}
          <Link
            to={isAdmin ? "/app/admin/dashboard" : "/app/guru/dashboard"}
            aria-label="Kembali ke Dashboard"
            className="flex items-center gap-2.5 px-2 pb-6 border-b border-border hover:opacity-90 transition-opacity focus-visible:rounded-lg"
          >
            <img
              src="/vokasi.png"
              alt="Logo Program Vokasi Sekolah"
              width={32}
              height={32}
              decoding="async"
              className="h-8 w-8 shrink-0 object-contain rounded-xl"
            />
            <div>
              <span className="text-[15px] font-bold tracking-tight block leading-none">
                Program Vokasi Sekolah
              </span>
              <span className="text-[10px] text-muted-foreground font-mono uppercase tracking-wider">
                {isSuperAdmin ? "Super Admin" : isAdmin ? "Admin Panel" : "Portal Guru"}
              </span>
            </div>
          </Link>

          {/* Navigation Links */}
          <nav aria-label="Menu Aplikasi" className="flex-1 space-y-1 py-4 overflow-y-auto">
            {nav.map((item) => {
              const Icon = item.icon;
              const active = pathname === item.to || pathname.startsWith(item.to + "/");
              return (
                <Link
                  key={item.to}
                  to={item.to}
                  onClick={() => setOpen(false)}
                  aria-current={active ? "page" : undefined}
                  className={cn(
                    "flex items-center gap-3 rounded-xl px-3 py-2.5 text-[13px] font-medium transition-all focus-visible:ring-2 focus-visible:ring-ai",
                    active
                      ? "bg-primary text-primary-foreground shadow-sm"
                      : "text-muted-foreground hover:bg-softgray hover:text-foreground",
                  )}
                >
                  <Icon
                    aria-hidden="true"
                    className={cn(
                      "h-4 w-4 shrink-0",
                      active ? "text-primary-foreground" : "text-muted-foreground",
                    )}
                  />
                  <span>{item.label}</span>
                </Link>
              );
            })}
          </nav>

          {/* User Profile Footer */}
          <div className="border-t border-border pt-3">
            <div className="flex items-center gap-2.5 px-2 py-2 rounded-xl bg-softgray/60 mb-2">
              <div
                aria-hidden="true"
                className="grid h-8 w-8 place-items-center rounded-full bg-primary/10 text-primary font-bold text-xs"
              >
                {me?.name ? me.name.charAt(0).toUpperCase() : "U"}
              </div>
              <div className="min-w-0 flex-1">
                <p className="text-xs font-semibold truncate leading-tight">
                  {me?.name || "Memuat..."}
                </p>
                <p className="text-[11px] text-muted-foreground truncate">
                  {me?.role === "ADMIN" ? "Administrator" : me?.schoolName || "Guru"}
                </p>
              </div>
            </div>
            <button
              type="button"
              onClick={signOut}
              aria-label="Keluar dari akun"
              className="flex w-full items-center justify-center gap-2 rounded-lg border border-border bg-background py-2 text-xs font-medium text-destructive hover:bg-destructive/10 transition-colors focus-visible:ring-2 focus-visible:ring-destructive"
            >
              <LogOut className="h-3.5 w-3.5" aria-hidden="true" /> Keluar
            </button>
          </div>
        </aside>

        {/* Content Area */}
        <div className="min-w-0 flex-1 flex flex-col">
          {/* Demo Mode Notice Banner */}
          {me?.isDemo ? (
            <div
              role="status"
              className="bg-amber-500/10 border-b border-amber-500/20 px-4 py-2 text-center text-xs font-medium text-amber-800 dark:text-amber-300 flex items-center justify-center gap-2"
            >
              <AlertTriangle
                className="h-4 w-4 shrink-0 text-amber-500 animate-pulse"
                aria-hidden="true"
              />
              <span>
                <strong>Mode Akun Demo (Lihat Saja):</strong> Anda sedang menguji coba mode demo
                (View Only). Pengubahan data dinonaktifkan.
              </span>
            </div>
          ) : null}

          {/* Header */}
          <header className="sticky top-0 z-30 flex items-center justify-between gap-3 border-b border-border bg-background/85 px-4 sm:px-6 py-3 backdrop-blur">
            <div className="flex min-w-0 items-center gap-3">
              <button
                type="button"
                onClick={() => setOpen((v) => !v)}
                aria-expanded={open}
                aria-label={open ? "Tutup menu navigasi sidebar" : "Buka menu navigasi sidebar"}
                className="grid h-9 w-9 place-items-center rounded-lg border border-border lg:hidden hover:bg-softgray focus-visible:ring-2 focus-visible:ring-ai"
              >
                {open ? (
                  <X className="h-4 w-4" aria-hidden="true" />
                ) : (
                  <Menu className="h-4 w-4" aria-hidden="true" />
                )}
              </button>
              <div>
                <h1 className="truncate text-base sm:text-lg font-bold tracking-tight">{title}</h1>
              </div>
            </div>

            <div className="flex items-center gap-2 sm:gap-3">
              {/* Global Search Trigger */}
              <button
                type="button"
                onClick={() => setSearchOpen(true)}
                aria-label="Buka pencarian global (Shortcut: ⌘K atau Ctrl+K)"
                className="flex items-center gap-2 rounded-xl border border-border bg-softgray/50 px-3 py-1.5 text-xs text-muted-foreground hover:bg-softgray hover:text-foreground transition-colors focus-visible:ring-2 focus-visible:ring-ai"
              >
                <Search className="h-3.5 w-3.5" aria-hidden="true" />
                <span className="hidden md:inline">Cari siswa, sekolah, mitra...</span>
                <span className="inline md:hidden">Cari</span>
                <kbd
                  aria-hidden="true"
                  className="hidden md:inline-block rounded border border-border bg-background px-1.5 py-0.5 text-[10px] font-mono"
                >
                  ⌘K
                </kbd>
              </button>

              {/* User Profile & Logout Dropdown */}
              <div className="relative">
                <button
                  type="button"
                  onClick={() => setUserMenuOpen((v) => !v)}
                  aria-expanded={userMenuOpen}
                  aria-haspopup="menu"
                  aria-label="Menu profil pengguna"
                  className="flex items-center gap-2 rounded-xl border border-border bg-background p-1.5 pr-2.5 hover:bg-softgray transition-colors focus-visible:ring-2 focus-visible:ring-ai"
                >
                  <div
                    aria-hidden="true"
                    className="grid h-7 w-7 place-items-center rounded-lg bg-primary/10 text-primary font-bold text-xs"
                  >
                    {me?.name ? me.name.charAt(0).toUpperCase() : "U"}
                  </div>
                  <div className="hidden sm:block text-left">
                    <p className="text-xs font-semibold leading-none">{me?.name || "Pengguna"}</p>
                    <p className="text-[10px] text-muted-foreground leading-tight mt-0.5 font-medium">
                      {isSuperAdmin ? "Super Admin" : isAdmin ? "Admin" : me?.schoolName || "Guru"}
                    </p>
                  </div>
                </button>

                {userMenuOpen ? (
                  <>
                    <div
                      className="fixed inset-0 z-40"
                      onClick={() => setUserMenuOpen(false)}
                      aria-hidden="true"
                    />
                    <div
                      role="menu"
                      aria-label="Menu Opsi Pengguna"
                      className="absolute right-0 top-full mt-2 z-50 w-64 rounded-2xl border border-border bg-background p-2.5 shadow-xl animate-in fade-in zoom-in-95 duration-100"
                    >
                      <div className="px-3 py-2 border-b border-border mb-1 space-y-1">
                        <p className="text-xs font-bold truncate">{me?.name || "Pengguna"}</p>
                        <p className="text-[11px] text-muted-foreground truncate">{me?.email}</p>
                        {me?.position ? (
                          <p className="text-[11px] font-medium text-foreground truncate">
                            💼 {me.position}
                          </p>
                        ) : null}
                        {me?.schoolName ? (
                          <p className="text-[11px] text-muted-foreground truncate">
                            🏫 {me.schoolName}
                          </p>
                        ) : null}
                        {me?.phone ? (
                          <p className="text-[11px] text-muted-foreground truncate">
                            📞 {me.phone}
                          </p>
                        ) : null}
                        <div className="pt-1">
                          <span
                            className={cn(
                              "inline-block rounded-md px-2 py-0.5 text-[10px] font-bold uppercase",
                              isSuperAdmin
                                ? "bg-purple-500/10 text-purple-600 dark:text-purple-400 border border-purple-500/20"
                                : isAdmin
                                  ? "bg-primary/10 text-primary border border-primary/20"
                                  : "bg-emerald-500/10 text-emerald-600 dark:text-emerald-400 border border-emerald-500/20",
                            )}
                          >
                            {isSuperAdmin ? "Super Admin" : isAdmin ? "Admin" : "Guru Pembimbing"}
                          </span>
                        </div>
                      </div>
                      <button
                        type="button"
                        role="menuitem"
                        onClick={() => {
                          setUserMenuOpen(false);
                          signOut();
                        }}
                        className="flex w-full items-center gap-2.5 rounded-xl px-3 py-2 text-xs font-semibold text-destructive hover:bg-destructive/10 transition-colors focus-visible:ring-2 focus-visible:ring-destructive"
                      >
                        <LogOut className="h-4 w-4" aria-hidden="true" />
                        <span>Keluar (Logout)</span>
                      </button>
                    </div>
                  </>
                ) : null}
              </div>

              {actions ? <div className="flex items-center gap-2">{actions}</div> : null}
            </div>
          </header>

          {/* Main Content */}
          <main
            id="main-content"
            tabIndex={-1}
            className="mx-auto w-full max-w-7xl px-4 sm:px-6 py-6 flex-1 outline-none"
          >
            {children}
          </main>
        </div>
      </div>

      {/* Mobile Drawer Overlay */}
      {open ? (
        <button
          type="button"
          aria-label="Tutup menu navigasi"
          onClick={() => setOpen(false)}
          className="fixed inset-0 z-30 bg-black/40 backdrop-blur-xs lg:hidden"
        />
      ) : null}

      {/* Complete Profile Modal for Google users */}
      {showCompleteProfileModal ? (
        <CompleteProfileModal me={me} onClose={() => setShowCompleteProfileModal(false)} />
      ) : null}

      {/* Global Search Modal */}
      <GlobalSearchModal open={searchOpen} onClose={() => setSearchOpen(false)} isAdmin={isAdmin} />
    </div>
  );
}
