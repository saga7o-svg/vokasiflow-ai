import { useEffect, useState } from "react";
import { Link } from "@tanstack/react-router";
import { useQuery } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { ChevronRight, Search, X } from "lucide-react";
import { globalSearch } from "@/lib/api.functions";

export function GlobalSearchModal({
  open,
  onClose,
  isAdmin,
}: {
  open: boolean;
  onClose: () => void;
  isAdmin: boolean;
}) {
  const [searchQuery, setSearchQuery] = useState("");
  const [searchDebounced, setSearchDebounced] = useState("");
  const runSearch = useServerFn(globalSearch);

  useEffect(() => {
    const timer = setTimeout(() => {
      setSearchDebounced(searchQuery);
    }, 250);
    return () => clearTimeout(timer);
  }, [searchQuery]);

  const { data: searchResults, isFetching: searchLoading } = useQuery({
    queryKey: ["global-search", searchDebounced],
    queryFn: () => runSearch({ data: { q: searchDebounced } }),
    enabled: open && searchDebounced.trim().length >= 2,
  });

  function handleClose() {
    setSearchQuery("");
    setSearchDebounced("");
    onClose();
  }

  if (!open) return null;

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="Pencarian Global"
      className="fixed inset-0 z-50 flex items-start justify-center p-4 pt-16 sm:pt-24 bg-black/50 backdrop-blur-xs animate-in fade-in duration-150"
    >
      <div className="w-full max-w-lg rounded-2xl border border-border bg-background shadow-2xl overflow-hidden">
        <div className="flex items-center gap-2 border-b border-border px-4 py-3">
          <Search className="h-4 w-4 text-muted-foreground" aria-hidden="true" />
          <input
            type="search"
            autoFocus
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            aria-label="Cari siswa, sekolah, atau mitra industri"
            placeholder="Ketik nama siswa, sekolah, atau perusahaan..."
            className="w-full bg-transparent text-sm outline-none placeholder:text-muted-foreground"
          />
          <button
            type="button"
            onClick={handleClose}
            aria-label="Tutup dialog pencarian"
            className="grid h-6 w-6 place-items-center rounded hover:bg-softgray text-muted-foreground focus-visible:ring-2 focus-visible:ring-ai"
          >
            <X className="h-4 w-4" aria-hidden="true" />
          </button>
        </div>

        <div className="max-h-80 overflow-y-auto p-3 space-y-3" role="region" aria-live="polite">
          {searchLoading ? (
            <p className="text-center py-6 text-xs text-muted-foreground">Mencari...</p>
          ) : null}

          {!searchLoading && searchQuery.trim().length < 2 ? (
            <p className="text-center py-6 text-xs text-muted-foreground">
              Ketik minimal 2 karakter untuk memulai pencarian.
            </p>
          ) : null}

          {!searchLoading &&
          searchQuery.trim().length >= 2 &&
          !searchResults?.students.length &&
          !searchResults?.schools.length &&
          !searchResults?.companies.length ? (
            <p className="text-center py-6 text-xs text-muted-foreground">
              Tidak ada hasil yang ditemukan untuk "{searchQuery}".
            </p>
          ) : null}

          {searchResults?.students.length ? (
            <div>
              <p className="text-[11px] font-semibold uppercase tracking-wider text-muted-foreground px-2 mb-1">
                Siswa ({searchResults.students.length})
              </p>
              <div className="space-y-1">
                {searchResults.students.map((s) => (
                  <Link
                    key={s.id}
                    to={isAdmin ? "/app/admin/students" : "/app/guru/students"}
                    onClick={handleClose}
                    className="flex items-center justify-between rounded-lg px-3 py-2 text-xs hover:bg-softgray transition-colors"
                  >
                    <div>
                      <span className="font-medium block">{s.name}</span>
                      <span className="text-muted-foreground text-[11px]">
                        NIS: {s.student_number} • {s.competency}
                      </span>
                    </div>
                    <ChevronRight className="h-3.5 w-3.5 text-muted-foreground" />
                  </Link>
                ))}
              </div>
            </div>
          ) : null}

          {searchResults?.schools.length ? (
            <div>
              <p className="text-[11px] font-semibold uppercase tracking-wider text-muted-foreground px-2 mb-1">
                Sekolah ({searchResults.schools.length})
              </p>
              <div className="space-y-1">
                {searchResults.schools.map((sc) => (
                  <Link
                    key={sc.id}
                    to="/app/admin/schools"
                    onClick={handleClose}
                    className="flex items-center justify-between rounded-lg px-3 py-2 text-xs hover:bg-softgray transition-colors"
                  >
                    <div>
                      <span className="font-medium block">{sc.name}</span>
                      <span className="text-muted-foreground text-[11px]">
                        {sc.city || "Indonesia"}
                      </span>
                    </div>
                    <ChevronRight className="h-3.5 w-3.5 text-muted-foreground" />
                  </Link>
                ))}
              </div>
            </div>
          ) : null}

          {searchResults?.companies.length ? (
            <div>
              <p className="text-[11px] font-semibold uppercase tracking-wider text-muted-foreground px-2 mb-1">
                Perusahaan Mitra ({searchResults.companies.length})
              </p>
              <div className="space-y-1">
                {searchResults.companies.map((c) => (
                  <Link
                    key={c.id}
                    to="/app/admin/companies"
                    onClick={handleClose}
                    className="flex items-center justify-between rounded-lg px-3 py-2 text-xs hover:bg-softgray transition-colors"
                  >
                    <div>
                      <span className="font-medium block">{c.name}</span>
                      <span className="text-muted-foreground text-[11px]">
                        {c.city || "Indonesia"}
                      </span>
                    </div>
                    <ChevronRight className="h-3.5 w-3.5 text-muted-foreground" />
                  </Link>
                ))}
              </div>
            </div>
          ) : null}
        </div>
      </div>
    </div>
  );
}
