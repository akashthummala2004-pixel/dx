import "server-only";
import { createHmac, randomBytes, timingSafeEqual } from "node:crypto";
import type { Tx } from "./db";
import { isLeader, visibleSectionIds, type User } from "./auth";

/** Class types, as on college timetables. */
export const SESSION_KINDS = {
  TR: { short: "TR", label: "Theory", hint: "Lecture" },
  PR: { short: "PR", label: "Practical", hint: "Lab" },
  TU: { short: "TU", label: "Tutorial", hint: "Tutorial" },
} as const;
export type SessionKind = keyof typeof SESSION_KINDS;
export const isKind = (k: unknown): k is SessionKind => typeof k === "string" && k in SESSION_KINDS;

/** Most universities in India require 75% attendance to sit the end-semester exam. */
export const REQUIRED_PCT = 75;

/** The QR on the projector changes every SLOT_MS; a code is accepted for its own slot and the one before. */
export const SLOT_MS = 15_000;
const slotNow = () => Math.floor(Date.now() / SLOT_MS);

export const newSessionSecret = () => randomBytes(24).toString("base64url");

const mac = (key: string, msg: string, len = 16) => createHmac("sha256", key).update(msg).digest("base64url").slice(0, len);
const safeEq = (a: string, b: string) => a.length === b.length && timingSafeEqual(Buffer.from(a), Buffer.from(b));

export function qrToken(secret: string, sessionId: string, slot = slotNow()) {
  return `${slot.toString(36)}.${mac(secret, `${sessionId}:${slot}`)}`;
}

export function verifyQrToken(secret: string, sessionId: string, token: string): boolean {
  const [s, sig] = String(token).split(".");
  const slot = parseInt(s, 36);
  if (!sig || !Number.isFinite(slot)) return false;
  const now = slotNow();
  if (slot !== now && slot !== now - 1) return false;
  return safeEq(sig, mac(secret, `${sessionId}:${slot}`));
}

/**
 * When a student scans the projector code with the phone's own camera app, the link opens the check-in page.
 * The code there is verified at once and swapped for a short "pass" bound to that student, so they have time
 * to take the selfie before submitting.
 */
const appKey = () => `mm-checkin:${process.env.SESSION_SECRET ?? "dev-only-secret-change-me-in-production-please-32+"}`;
const PASS_MS = 3 * 60_000;
export function scanPass(sessionId: string, studentId: string) {
  const exp = Date.now() + PASS_MS;
  return `${exp.toString(36)}.${mac(appKey(), `${sessionId}:${studentId}:${exp}`, 22)}`;
}
export function verifyScanPass(sessionId: string, studentId: string, pass: string): boolean {
  const [e, sig] = String(pass).split(".");
  const exp = parseInt(e, 36);
  if (!sig || !Number.isFinite(exp) || exp < Date.now()) return false;
  return safeEq(sig, mac(appKey(), `${sessionId}:${studentId}:${exp}`, 22));
}

/** Great-circle distance in metres. */
export function distanceM(lat1: number, lng1: number, lat2: number, lng2: number) {
  const R = 6_371_000, rad = Math.PI / 180;
  const dLat = (lat2 - lat1) * rad, dLng = (lng2 - lng1) * rad;
  const a = Math.sin(dLat / 2) ** 2 + Math.cos(lat1 * rad) * Math.cos(lat2 * rad) * Math.sin(dLng / 2) ** 2;
  return Math.round(2 * R * Math.asin(Math.sqrt(a)));
}

/** Classes still needed (all attended) to reach the required %, or classes that can be missed while staying above it. */
export function attendanceAdvice(attended: number, held: number, req = REQUIRED_PCT) {
  if (!held) return null;
  const r = req / 100;
  if (attended / held >= r) return { kind: "can_miss" as const, n: Math.floor(attended / r - held) };
  return { kind: "need" as const, n: Math.ceil((r * held - attended) / (1 - r)) };
}

export type SubjectAttendance = { subject_id: string; subject: string; kind: SessionKind; held: number; attended: number };

/**
 * Sessions held for a section (closed or past their window) and how many the student attended, per subject and class type.
 * Check-ins still "in review" do not count until a lecturer approves them.
 */
export async function subjectAttendance(tx: Tx, studentId: string, sectionId: string): Promise<SubjectAttendance[]> {
  return tx.q<SubjectAttendance>(
    `select s.subject_id, sub.name as subject, s.kind, count(*)::int as held,
            count(c.id) filter (where c.status = 'present')::int as attended
     from class_sessions s join subjects sub on sub.id = s.subject_id
     left join session_checkins c on c.session_id = s.id and c.student_id = $1
     where s.section_id = $2 and (s.closed_at is not null or s.ends_at < now())
     group by s.subject_id, sub.name, s.kind order by sub.name, s.kind`,
    [studentId, sectionId],
  );
}

export const pctOf = (a: number, b: number) => (b ? Math.round((100 * a) / b) : null);

/** The lecturer who started a session, or a leader who can see that class, may run and review it. */
export async function manageableSession(u: User, tx: Tx, id: string) {
  if (!/^[0-9a-f-]{36}$/i.test(id)) return null;
  const s = await tx.one<{ id: string; section_id: string; teacher_id: string; secret: string }>("select id, section_id, teacher_id, secret from class_sessions where id = $1", [id]);
  if (!s) return null;
  if (s.teacher_id === u.id) return s;
  return isLeader(u.role) && (await visibleSectionIds(u, tx)).includes(s.section_id) ? s : null;
}

export type SectionReport = {
  subjects: { id: string; name: string; held: number }[];
  students: { id: string; name: string; roll_no: string | null; cells: Record<string, number>; attended: number }[];
  held: number;
};

/** Student × subject attendance for one section, counting sessions whose window has closed. Present only (review/rejected don't count). */
export async function sectionReport(tx: Tx, sectionId: string, kind?: SessionKind): Promise<SectionReport> {
  const k = kind ? "and s.kind = $2" : "";
  const args = kind ? [sectionId, kind] : [sectionId];
  const [subjects, students, cells] = await Promise.all([
    tx.q<{ id: string; name: string; held: number }>(
      `select sub.id, sub.name, count(*)::int as held from class_sessions s join subjects sub on sub.id = s.subject_id
       where s.section_id = $1 and (s.closed_at is not null or s.ends_at < now()) ${k} group by sub.id, sub.name order by sub.name`, args),
    tx.q<{ id: string; name: string; roll_no: string | null }>(
      "select u.id, u.name, sp.roll_no from student_profiles sp join users u on u.id = sp.user_id where sp.section_id = $1 order by sp.roll_no nulls last, u.name", [sectionId]),
    tx.q<{ student_id: string; subject_id: string; n: number }>(
      `select c.student_id, s.subject_id, count(*)::int as n from session_checkins c join class_sessions s on s.id = c.session_id
       where s.section_id = $1 and c.status = 'present' and (s.closed_at is not null or s.ends_at < now()) ${k} group by 1, 2`, args),
  ]);
  const by = new Map<string, Record<string, number>>();
  for (const c of cells) (by.get(c.student_id) ?? by.set(c.student_id, {}).get(c.student_id)!)[c.subject_id] = c.n;
  return {
    subjects,
    held: subjects.reduce((n, s) => n + s.held, 0),
    students: students.map((s) => {
      const cs = by.get(s.id) ?? {};
      return { ...s, cells: cs, attended: Object.values(cs).reduce((a, b) => a + b, 0) };
    }),
  };
}
