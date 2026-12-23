import "server-only";
import type { Tx } from "./db";
import type { User } from "./auth";

export type GradeBand = { grade: string; min: number; point?: number };
/** CBSE 8-point scale (secondary). Institutions can replace it in Examinations → Grading. */
export const CBSE_GRADING: GradeBand[] = [
  { grade: "A1", min: 91, point: 10 }, { grade: "A2", min: 81, point: 9 }, { grade: "B1", min: 71, point: 8 },
  { grade: "B2", min: 61, point: 7 }, { grade: "C1", min: 51, point: 6 }, { grade: "C2", min: 41, point: 5 },
  { grade: "D", min: 33, point: 4 }, { grade: "E", min: 0, point: 0 },
];

export function gradeFor(pct: number | null, scale: GradeBand[]) {
  if (pct == null) return null;
  return [...scale].sort((a, b) => b.min - a.min).find((b) => pct >= b.min) ?? scale[scale.length - 1];
}

export async function gradingScale(tx: Tx): Promise<GradeBand[]> {
  const r = await tx.one<{ grading: GradeBand[] | null }>("select grading from institutions limit 1");
  return r?.grading?.length ? r.grading : CBSE_GRADING;
}

export type Period = { label: string; start: string; end: string };
export const DEFAULT_PERIODS: Period[] = [
  { label: "1", start: "09:00", end: "09:45" }, { label: "2", start: "09:45", end: "10:30" },
  { label: "3", start: "10:45", end: "11:30" }, { label: "4", start: "11:30", end: "12:15" },
  { label: "5", start: "13:00", end: "13:45" }, { label: "6", start: "13:45", end: "14:30" },
  { label: "7", start: "14:45", end: "15:30" }, { label: "8", start: "15:30", end: "16:15" },
];
export async function schoolPeriods(tx: Tx): Promise<Period[]> {
  const r = await tx.one<{ periods: Period[] | null }>("select periods from institutions limit 1");
  return r?.periods?.length ? r.periods : DEFAULT_PERIODS;
}
export const DAYS = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];
/** 1 = Monday … 6 = Saturday; Sunday returns 0. Uses India time. */
export function todayDow() {
  const d = new Date(new Date().toLocaleString("en-US", { timeZone: "Asia/Kolkata" })).getDay();
  return d === 0 ? 0 : d;
}
export function todayIST() {
  return new Date().toLocaleDateString("en-CA", { timeZone: "Asia/Kolkata" });
}

/** The children linked to this parent, and the one currently selected (?child=). */
export async function parentChildren(u: User, tx: Tx, selected?: string) {
  const kids = await tx.q<{ id: string; name: string; section_id: string; section: string; grade: string; branch_id: string; roll_no: string; admission_no: string | null }>(
    `select u.id, u.name, sp.section_id, s.grade || ' ' || s.name as section, s.grade, s.branch_id, sp.roll_no, sp.admission_no
     from student_profiles sp join users u on u.id = sp.user_id join sections s on s.id = sp.section_id
     where sp.guardian_id = $1 and u.active order by u.name`, [u.id]);
  return { kids, child: kids.find((k) => k.id === selected) ?? kids[0] ?? null };
}

export const EVENT_KINDS: Record<string, { label: string; tone: string }> = {
  holiday: { label: "Holiday", tone: "bg-red-50 text-red-700" },
  exam: { label: "Exam", tone: "bg-violet-50 text-violet-700" },
  event: { label: "Event", tone: "bg-brand-50 text-brand-700" },
  ptm: { label: "Parent-teacher meeting", tone: "bg-amber-50 text-amber-800" },
  sports: { label: "Sports", tone: "bg-emerald-50 text-emerald-700" },
  other: { label: "Other", tone: "bg-slate-100 text-slate-700" },
};

/** Staff a parent may write to about a child: the child's subject teachers and their branch's principal(s). */
export async function contactsFor(tx: Tx, studentId: string) {
  return tx.q<{ id: string; name: string; role: string; detail: string }>(
    `select u.id, u.name, 'teacher' as role, string_agg(distinct sub.name, ', ') as detail
       from student_profiles sp join teacher_assignments ta on ta.section_id = sp.section_id join users u on u.id = ta.teacher_id join subjects sub on sub.id = ta.subject_id
       where sp.user_id = $1 and u.active group by u.id, u.name
     union all
     select u.id, u.name, u.role, case when u.role = 'principal' then 'Principal' else 'School office' end
       from student_profiles sp join sections s on s.id = sp.section_id join users u on (u.role = 'principal' and u.branch_id = s.branch_id)
       where sp.user_id = $1 and u.active
     order by role desc, name`, [studentId]);
}
