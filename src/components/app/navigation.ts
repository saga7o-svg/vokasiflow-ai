import {
  Award,
  Briefcase,
  Building2,
  CalendarCheck,
  Compass,
  FileText,
  LayoutDashboard,
  School,
  TrendingUp,
  UserCog,
  Users,
  type LucideIcon,
} from "lucide-react";

export interface NavItem {
  to: string;
  label: string;
  icon: LucideIcon;
  superAdminOnly?: boolean;
}

export const adminNav: NavItem[] = [
  { to: "/app/admin/dashboard", label: "Dashboard", icon: LayoutDashboard },
  { to: "/app/admin/recommendations", label: "Smart Matching AI", icon: Compass },
  { to: "/app/admin/internships", label: "Data Peserta Magang", icon: Briefcase },
  { to: "/app/admin/students", label: "Data Siswa", icon: Users },
  { to: "/app/admin/schools", label: "Data Sekolah", icon: School },
  { to: "/app/admin/companies", label: "PKT", icon: Building2 },
  { to: "/app/admin/performance", label: "Performa AI", icon: Award },
  { to: "/app/admin/forecasting", label: "Forecasting AI", icon: TrendingUp },
  { to: "/app/admin/users", label: "Manajemen User", icon: UserCog, superAdminOnly: true },
];

export const guruNav: NavItem[] = [
  { to: "/app/guru/dashboard", label: "Dashboard", icon: LayoutDashboard },
  { to: "/app/guru/students", label: "Data Siswa", icon: Users },
  { to: "/app/guru/internships", label: "Pengajuan Magang", icon: FileText },
  { to: "/app/guru/companies", label: "PKT", icon: Building2 },
  { to: "/app/guru/monitoring", label: "Monitoring & Log", icon: CalendarCheck },
  { to: "/app/guru/evaluations", label: "Penilaian Magang", icon: Award },
];
