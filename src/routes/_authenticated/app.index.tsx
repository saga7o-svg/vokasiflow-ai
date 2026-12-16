import { createFileRoute, Link, useNavigate } from "@tanstack/react-router";
import { useEffect } from "react";
import { Card, Loading } from "@/components/app/shell";
import { useMe } from "@/hooks/use-me";

export const Route = createFileRoute("/_authenticated/app/")({
  head: () => ({
    meta: [
      { title: "Dashboard — VokasiFlow AI" },
      { name: "description", content: "Ringkasan program magang vokasi." },
      { name: "robots", content: "noindex" },
    ],
  }),
  component: AppIndexRedirect,
});

function isAuthFailure(error: unknown): boolean {
  const msg = error instanceof Error ? error.message : String(error ?? "");
  return /unauthorized|401|expired token/i.test(msg);
}

function AppIndexRedirect() {
  const { data: me, isError, error, refetch } = useMe();
  const navigate = useNavigate();

  const shouldRedirectToAuth = isError && isAuthFailure(error);

  useEffect(() => {
    if (me) {
      if (me.role === "ADMIN" || me.role === "SUPER_ADMIN") {
        navigate({ to: "/app/admin/dashboard", replace: true });
      } else {
        navigate({ to: "/app/guru/dashboard", replace: true });
      }
    } else if (shouldRedirectToAuth) {
      navigate({ to: "/auth", search: { mode: "login" }, replace: true });
    }
  }, [me, shouldRedirectToAuth, navigate]);

  if (isError && !shouldRedirectToAuth) {
    return (
      <div className="flex min-h-[60vh] items-center justify-center p-6">
        <Card className="max-w-md border-destructive/20 bg-destructive/5 p-6 text-center">
          <h2 className="text-base font-semibold text-foreground">Gagal Memuat Profil Pengguna</h2>
          <p className="mt-2 text-xs text-muted-foreground">
            Gagal memuat profil dari server. Jika kuota harian database penuh, coba beberapa saat
            lagi atau muat ulang.
          </p>
          <div className="mt-4 flex flex-wrap justify-center gap-2">
            <button
              type="button"
              onClick={() => void refetch()}
              className="rounded-xl bg-primary px-4 py-2 text-xs font-semibold text-primary-foreground hover:opacity-95"
            >
              Coba Lagi
            </button>
            <Link
              to="/auth"
              search={{ mode: "login" }}
              className="rounded-xl border border-border bg-background px-4 py-2 text-xs font-semibold text-foreground hover:bg-accent"
            >
              Kembali ke Halaman Masuk
            </Link>
          </div>
        </Card>
      </div>
    );
  }

  return (
    <div className="flex min-h-[60vh] flex-col items-center justify-center p-6 text-center">
      <Loading count={2} />
      <p className="mt-4 text-xs text-muted-foreground animate-pulse">
        Mengarahkan ke dashboard Anda...
      </p>
    </div>
  );
}
