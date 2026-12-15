import type { ComponentType, ReactNode } from "react";
import { cn } from "@/lib/utils";

export function Card({
  children,
  className,
  onClick,
}: {
  children: ReactNode;
  className?: string;
  onClick?: () => void;
}) {
  return (
    <div
      onClick={onClick}
      className={cn(
        "rounded-2xl border border-border bg-background p-5 shadow-xs transition-shadow hover:shadow-soft",
        className,
      )}
    >
      {children}
    </div>
  );
}

export function Kpi({
  label,
  value,
  hint,
  icon: Icon,
  variant = "default",
}: {
  label: string;
  value: string | number;
  hint?: string;
  icon?: ComponentType<{ className?: string }>;
  variant?: "default" | "ai" | "good" | "warn";
}) {
  return (
    <Card className="flex flex-col justify-between">
      <div className="flex items-start justify-between">
        <p className="text-[12px] font-medium uppercase tracking-wider text-muted-foreground">
          {label}
        </p>
        {Icon ? (
          <span
            className={cn(
              "grid h-8 w-8 place-items-center rounded-xl",
              variant === "ai" && "bg-ai-soft text-ai",
              variant === "good" && "bg-good/15 text-good",
              variant === "warn" && "bg-warn/15 text-warn",
              variant === "default" && "bg-softgray text-muted-foreground",
            )}
          >
            <Icon className="h-4 w-4" />
          </span>
        ) : null}
      </div>
      <div className="mt-3">
        <p className="font-display text-3xl font-extrabold tracking-tight">{value}</p>
        {hint ? <p className="mt-1 text-[12px] text-muted-foreground">{hint}</p> : null}
      </div>
    </Card>
  );
}

const statusStyles: Record<string, { label: string; className: string }> = {
  DRAFT: { label: "Draft", className: "bg-softgray text-muted-foreground" },
  SUBMITTED: { label: "Diajukan", className: "bg-warn/20 text-warn font-semibold" },
  APPROVED: { label: "Disetujui", className: "bg-good/15 text-good font-semibold" },
  ACTIVE: { label: "Aktif Magang", className: "bg-ai-soft text-ai font-semibold" },
  COMPLETED: { label: "Selesai", className: "bg-good/20 text-good font-semibold" },
  REJECTED: { label: "Ditolak", className: "bg-destructive/15 text-destructive font-semibold" },
  CANCELLED: { label: "Dibatalkan", className: "bg-softgray text-muted-foreground" },
  PRESENT: { label: "Hadir", className: "bg-good/20 text-good" },
  LATE: { label: "Terlambat", className: "bg-warn/20 text-warn" },
  ABSENT: { label: "Alpa", className: "bg-destructive/20 text-destructive" },
  EXCUSED: { label: "Izin / Sakit", className: "bg-ai-soft text-ai" },
  INACTIVE: { label: "Non-Aktif", className: "bg-softgray text-muted-foreground" },
};

export function StatusBadge({ status }: { status: string }) {
  const info = statusStyles[status] ?? {
    label: status,
    className: "bg-softgray text-foreground",
  };
  return (
    <span
      className={cn(
        "inline-flex items-center gap-1 rounded-full px-2.5 py-0.5 text-[11px] font-medium leading-none",
        info.className,
      )}
    >
      {info.label}
    </span>
  );
}

export function EmptyState({
  icon: Icon,
  title,
  description,
  action,
}: {
  icon?: ComponentType<{ className?: string }>;
  title: string;
  description?: string;
  action?: ReactNode;
}) {
  return (
    <div className="rounded-2xl border border-dashed border-border p-10 text-center flex flex-col items-center justify-center">
      {Icon ? (
        <div className="mb-3 flex h-10 w-10 items-center justify-center rounded-2xl bg-muted/60 text-muted-foreground">
          <Icon className="h-5 w-5" />
        </div>
      ) : null}
      <p className="text-sm font-semibold">{title}</p>
      {description ? (
        <p className="mt-1 text-xs text-muted-foreground max-w-sm">{description}</p>
      ) : null}
      {action ? <div className="mt-4">{action}</div> : null}
    </div>
  );
}

export function Loading({ count = 3 }: { count?: number }) {
  return (
    <div className="grid gap-3">
      {Array.from({ length: count }).map((_, i) => (
        <div key={i} className="h-20 animate-pulse rounded-2xl bg-softgray/80" />
      ))}
    </div>
  );
}
