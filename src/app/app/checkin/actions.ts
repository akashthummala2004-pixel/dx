"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { requireUser, db, visibleSectionIds, audit, isLeader } from "@/lib/auth";
import { distanceM, isKind, manageableSession, newSessionSecret, SESSION_KINDS, verifyQrToken, verifyScanPass } from "@/lib/checkin";

type State = { error?: string; message?: string } | null;

/* ───────── lecturer ───────── */

export async function startSession(_: State, f: FormData): Promise<State> {
  const u = await requireUser("teacher", "hod", "principal", "management");
  if (!u.selfCheckin) return { error: "Class check-in is switched off for this institution." };
  const [sectionId, subjectId] = String(f.get("class") ?? "").split(":");
  const kind = String(f.get("kind") ?? "TR");
  const minutes = Math.round(Number(f.get("minutes") ?? 10));
  const room = String(f.get("room") ?? "").trim().slice(0, 40) || null;
  if (!sectionId || !subjectId) return { error: "Choose the class and subject." };
  if (!isKind(kind)) return { error: "Choose Theory, Practical or Tutorial." };
  if (!(minutes >= 2 && minutes <= 180)) return { error: "Keep scanning open for 2 to 180 minutes." };
  const id = await db(u, async (tx) => {
    // teachers may only run sessions for subjects they teach; leaders for any visible class
    const ok = isLeader(u.role)
      ? (await visibleSectionIds(u, tx)).includes(sectionId) && !!(await tx.one("select 1 from subjects where id = $1", [subjectId]))
      : !!(await tx.one("select 1 from teacher_assignments where teacher_id = $1 and section_id = $2 and subject_id = $3", [u.id, sectionId, subjectId]));
    if (!ok) return null;
    // one live session per class at a time: close any earlier one still open
    await tx.q("update class_sessions set closed_at = now() where section_id = $1 and closed_at is null and ends_at > now()", [sectionId]);
    const s = await tx.one<{ id: string }>(
      `insert into class_sessions (institution_id, section_id, subject_id, teacher_id, kind, room, secret, ends_at)
       values ($1,$2,$3,$4,$5,$6,$7, now() + make_interval(mins => $8)) returning id`,
      [u.institutionId, sectionId, subjectId, u.id, kind, room, newSessionSecret(), minutes]);
    await audit(u, tx, "checkin.session_start", { id: s!.id, sectionId, subjectId, kind });
    return s!.id;
  });
  if (!id) return { error: "You don't teach that subject to this class." };
  redirect(`/app/checkin/${id}`);
}

const ownSession = manageableSession;

export async function endSession(id: string): Promise<State> {
  const u = await requireUser("teacher", "hod", "principal", "management");
  const r = await db(u, async (tx) => {
    if (!(await ownSession(u, tx, id))) return { error: "Not found." };
    await tx.q("update class_sessions set closed_at = coalesce(closed_at, now()) where id = $1", [id]);
    await audit(u, tx, "checkin.session_end", { id });
    return { message: "Attendance closed." };
  });
  revalidatePath(`/app/checkin/${id}`);
  revalidatePath("/app/checkin");
  return r;
}

export async function extendSession(id: string, minutes: number): Promise<State> {
  const u = await requireUser("teacher", "hod", "principal", "management");
  const m = Math.min(60, Math.max(1, Math.round(minutes)));
  const r = await db(u, async (tx) => {
    if (!(await ownSession(u, tx, id))) return { error: "Not found." };
    await tx.q("update class_sessions set closed_at = null, ends_at = greatest(ends_at, now()) + make_interval(mins => $2) where id = $1", [id, m]);
    return { message: `Scanning open for ${m} more minutes.` };
  });
  revalidatePath(`/app/checkin/${id}`);
  return r;
}

export async function reviewCheckin(checkinId: string, approve: boolean): Promise<State> {
  const u = await requireUser("teacher", "hod", "principal", "management");
  return db(u, async (tx) => {
    const c = await tx.one<{ session_id: string }>("select session_id from session_checkins where id = $1", [checkinId]);
    if (!c || !(await ownSession(u, tx, c.session_id))) return { error: "Not found." };
    await tx.q("update session_checkins set status = $2, reviewed_by = $3, reviewed_at = now() where id = $1", [checkinId, approve ? "present" : "rejected", u.id]);
    await audit(u, tx, approve ? "checkin.approve" : "checkin.reject", { checkinId });
    return { message: approve ? "Marked present." : "Rejected." };
  });
}

/** For a student without a phone (or a dead battery): the lecturer marks them present by hand. */
export async function markManually(sessionId: string, studentId: string, present: boolean): Promise<State> {
  const u = await requireUser("teacher", "hod", "principal", "management");
  return db(u, async (tx) => {
    const s = await ownSession(u, tx, sessionId);
    if (!s) return { error: "Not found." };
    if (!(await tx.one("select 1 from student_profiles where user_id = $1 and section_id = $2", [studentId, s.section_id]))) return { error: "Not in this class." };
    if (present)
      await tx.q(
        `insert into session_checkins (institution_id, session_id, student_id, method, status, reviewed_by, reviewed_at)
         values ($1,$2,$3,'manual','present',$4, now())
         on conflict (session_id, student_id) do update set status = 'present', reviewed_by = $4, reviewed_at = now()`,
        [u.institutionId, sessionId, studentId, u.id]);
    else await tx.q("delete from session_checkins where session_id = $1 and student_id = $2", [sessionId, studentId]);
    await audit(u, tx, present ? "checkin.manual_present" : "checkin.manual_remove", { sessionId, studentId });
    return { message: present ? "Marked present." : "Removed." };
  });
}

/* ───────── student ───────── */

export type CheckinInput = {
  sessionId: string;
  token?: string; // from scanning the projector QR inside the app
  pass?: string; // from opening the projector link with the phone camera
  selfie: string;
  lat?: number | null;
  lng?: number | null;
  accuracy?: number | null;
  device?: string;
};
export type CheckinResult =
  | { ok: true; status: "present" | "review"; subject: string; kind: string; teacher: string; at: string; reasons: string[] }
  | { ok: false; error: string; retry?: boolean };

const MAX_SELFIE = 180_000; // ~130 KB JPEG as a data URL

export async function checkIn(input: CheckinInput): Promise<CheckinResult> {
  const u = await requireUser("student");
  if (!u.selfCheckin) return { ok: false, error: "Class check-in is switched off for your institution." };
  const selfie = String(input.selfie ?? "");
  if (!/^data:image\/jpeg;base64,[A-Za-z0-9+/=]+$/.test(selfie) || selfie.length > MAX_SELFIE) return { ok: false, error: "Take the selfie again." };
  const lat = Number.isFinite(input.lat) ? Number(input.lat) : null;
  const lng = Number.isFinite(input.lng) ? Number(input.lng) : null;
  const accuracy = Number.isFinite(input.accuracy) ? Math.round(Number(input.accuracy)) : null;
  const device = String(input.device ?? "").slice(0, 64) || null;

  const r = await db(u, async (tx): Promise<CheckinResult> => {
    const s = await tx.one<{ id: string; section_id: string; secret: string; open: boolean; subject: string; kind: string; teacher: string;
      geo_lat: number | null; geo_lng: number | null; geo_radius_m: number }>(
      `select s.id, s.section_id, s.secret, (s.closed_at is null and s.ends_at > now()) as open, sub.name as subject, s.kind, t.name as teacher,
              b.geo_lat, b.geo_lng, b.geo_radius_m
       from class_sessions s join subjects sub on sub.id = s.subject_id join users t on t.id = s.teacher_id
       join sections sec on sec.id = s.section_id join branches b on b.id = sec.branch_id
       where s.id = $1`, [input.sessionId]);
    const mine = await tx.one<{ section_id: string }>("select section_id from student_profiles where user_id = $1", [u.id]);
    if (!s || !mine || s.section_id !== mine.section_id) return { ok: false, error: "This QR code is for a different class." };
    if (!s.open) return { ok: false, error: "Attendance for this class is closed. Ask your lecturer." };
    const codeOk = input.pass ? verifyScanPass(s.id, u.id, input.pass) : !!input.token && verifyQrToken(s.secret, s.id, input.token);
    if (!codeOk) return { ok: false, error: "That code has expired. Scan the code on the screen again.", retry: true };
    const already = await tx.one<{ status: string }>("select status from session_checkins where session_id = $1 and student_id = $2", [s.id, u.id]);
    if (already) return { ok: false, error: already.status === "rejected" ? "Your lecturer rejected this check-in. Speak to them." : "You're already marked for this class." };

    const reasons: string[] = [];
    let dist: number | null = null;
    if (s.geo_lat != null && s.geo_lng != null) {
      if (lat == null || lng == null) reasons.push("Location not shared");
      else {
        dist = distanceM(lat, lng, s.geo_lat, s.geo_lng);
        // allow for GPS error indoors, but never more than 150 m of slack
        if (dist > s.geo_radius_m + Math.min(accuracy ?? 0, 150)) reasons.push(`${dist >= 1000 ? `${(dist / 1000).toFixed(1)} km` : `${dist} m`} from campus`);
      }
    }
    if (device) {
      const other = await tx.one<{ name: string }>(
        "select u.name from session_checkins c join users u on u.id = c.student_id where c.session_id = $1 and c.device = $2 and c.student_id <> $3 limit 1", [s.id, device, u.id]);
      if (other) reasons.push(`Same phone as ${other.name}`);
    }
    const status = reasons.length ? "review" : "present";
    const row = await tx.one<{ at: string }>(
      `insert into session_checkins (institution_id, session_id, student_id, status, reasons, selfie, lat, lng, accuracy_m, distance_m, device)
       values ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11) on conflict (session_id, student_id) do nothing returning checked_at as at`,
      [u.institutionId, s.id, u.id, status, reasons, selfie, lat, lng, accuracy, dist, device]);
    if (!row) return { ok: false, error: "You're already marked for this class." };
    return { ok: true, status, subject: s.subject, kind: SESSION_KINDS[s.kind as keyof typeof SESSION_KINDS]?.label ?? s.kind, teacher: s.teacher, at: row.at, reasons };
  });
  if (r.ok) revalidatePath("/app/checkin");
  return r;
}
