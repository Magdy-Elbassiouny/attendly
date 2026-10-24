export type Role = "super_admin" | "admin" | "doctor" | "assistant" | "student";
export type SessionKind = "lecture" | "section";
export type Status = "present" | "late" | "absent" | "excused";
export type SessionState = "scheduled" | "active" | "closed" | "cancelled";

export interface Profile {
  id: string;
  full_name: string;
  role: Role;
  email: string;
  department_id: string | null;
  academic_level_id: string | null;
  university_id: string;
  locale: string;
  is_active: boolean;
  created_at?: string;
}

export interface Course {
  id: string;
  code: string;
  name: string;
  department_id: string;
  academic_level_id: string;
  term_id: string;
  attendance_enabled: boolean;
  created_at?: string;
}

export interface Lecture {
  id: string;
  course_id: string;
  title: string;
  scheduled_at: string;
  started_at: string | null;
  closes_at: string | null;
  state: SessionState;
  duration_minutes: number;
  late_after_minutes: number;
  qr_version: number;
  paused: boolean;
  kind?: SessionKind;
  created_by?: string;
  courses?: { name: string; code: string };
  profiles?: { full_name: string };
}

export interface Attendance {
  id: string;
  student_id: string;
  session_id: string;
  status: Status;
  recorded_at: string;
  method: string;
}

export interface SystemSettings {
  id: boolean;
  university_name: string;
  timezone: string;
  qr_ttl_seconds: number;
  default_session_duration_minutes: number;
  default_late_threshold_minutes: number;
  low_attendance_threshold: number;
  registration_enabled: boolean;
  brand_name: string;
  course_attendance_default: boolean;
  allowed_email_domains: string[];
}

export interface SuperAdminKPI {
  total_doctors: number;
  active_doctors: number;
  total_students: number;
  students_in_active_courses: number;
  total_courses: number;
  courses_attendance_enabled: number;
  total_lectures: number;
  today_lectures: number;
  active_qr_sessions: number;
  total_attendance_records: number;
  overall_attendance_rate: number;
}

export interface SuperAdminStats {
  kpi: SuperAdminKPI;
  daily: { date: string; present: number; late: number; absent: number }[];
  weekly: { week: string; sessions: number; attended: number }[];
  monthly: { month: string; rate: number }[];
  status_distribution: { present: number; late: number; absent: number; excused: number };
  student_registrations: { date: string; count: number }[];
  doctor_registrations: { date: string; count: number }[];
  active_courses: { id: string; name: string; code: string; sessions: number; attended: number }[];
  department_attendance: { id: string; name: string; total_records: number; attendance_rate: number }[];
}

export interface AuditLogItem {
  id: number;
  actor_id: string | null;
  action: string;
  resource: string;
  resource_id: string | null;
  details: Record<string, unknown> | null;
  created_at: string;
  profiles?: { full_name: string; email: string; role: Role } | null;
}
