export interface SchoolDoc {
  id: string;
  name: string;
  school_code: string;
  address: string | null;
  city: string | null;
  province: string | null;
  contact_name?: string | null;
  contact_phone?: string | null;
  mentor?: string | null;
  partnership_type?: string | null;
  status: string;
  created_at?: string;
  updated_at?: string;
}

export interface StudentDoc {
  id: string;
  school_id: string;
  student_number: string;
  name: string;
  gender: string | null;
  birth_date: string | null;
  phone: string | null;
  email: string | null;
  competency: string;
  status: string;
  created_at?: string;
  updated_at?: string;
  batch_id?: string | null;
  mentor?: string | null;
  city?: string | null;
  program_status?: string | null;
  talent_pool_year?: string | null;
  driving_r4?: string | null;
  sim_a?: string | null;
  sim_c?: string | null;
  theory_score?: string | null;
  interview_score?: string | null;
  graduation_status?: string | null;
}

export interface CompanyBranchDoc {
  id: string;
  branch_name: string;
  address: string;
  city?: string | null;
  province?: string | null;
  contact_person?: string | null;
  phone?: string | null;
  internCount?: number;
}

export interface CompanyDoc {
  id: string;
  name: string;
  company_code: string;
  industry: string | null;
  address: string | null;
  city: string | null;
  province: string | null;
  contact_name: string | null;
  contact_email: string | null;
  contact_phone: string | null;
  status: string;
  created_at?: string;
  updated_at?: string;
}

export interface CompanyQuotaDoc {
  id: string;
  company_id: string;
  competency: string;
  period: string;
  quota: number;
  used_quota: number;
  created_at?: string;
  updated_at?: string;
}

export interface ProfileDoc {
  id: string;
  name: string;
  email: string;
  school_id: string | null;
  role?: string;
  phone?: string | null;
  position?: string | null;
  status: string;
  created_at?: string;
  updated_at?: string;
}

export interface InternshipReportDoc {
  id: string;
  internship_id: string;
  school_id?: string | null;
  report_date: string;
  activity: string;
  achievement: string | null;
  obstacles: string | null;
  notes: string | null;
  created_by: string | null;
  created_at?: string;
  updated_at?: string;
}

export interface AttendanceDoc {
  id: string;
  internship_id: string;
  school_id?: string | null;
  date: string;
  status: string;
  check_in?: string | null;
  check_out?: string | null;
  notes: string | null;
  created_at?: string;
}

export interface EvaluationDoc {
  id: string;
  internship_id: string;
  school_id?: string | null;
  technical_score: number;
  non_technical_score: number;
  discipline_score: number;
  attendance_score: number;
  final_score: number;
  evaluator_name: string | null;
  notes: string | null;
  created_at?: string;
  updated_at?: string;
}

export interface InternshipListItem {
  id: string;
  student_id: string;
  company_id: string;
  school_id: string;
  competency: string;
  status: string;
  period: string | null;
  start_date: string | null;
  end_date: string | null;
  approval_note: string | null;
  rejection_note: string | null;
  batch_no: string;
  training_center: string;
  student_name: string;
  participant_name?: string;
  mentor: string | null;
  city: string | null;
  driving_skill: string;
  student_status: string;
  target_pkt: string;
  jobdesk: string;
  placement_month: string;
  email: string | null;
  phone: string | null;
  internship_status: string;
  created_at?: string;
  updated_at?: string;
  students: {
    id?: string;
    name: string | null;
    student_number: string | null;
    email?: string | null;
    phone?: string | null;
    competency?: string | null;
    birth_date?: string | null;
    gender?: string | null;
  } | null;
  schools: {
    id?: string;
    name: string | null;
    city?: string | null;
    school_code?: string | null;
  } | null;
  companies: {
    id?: string;
    name: string | null;
    city?: string | null;
  } | null;
  evaluations: { final_score?: number | null } | null;
}
