"use server";

import { revalidatePath } from "next/cache";
import { requireUser, db, audit } from "@/lib/auth";
import { safeReplyFor, screen } from "@/lib/safety";
import { tutorReply } from "@/lib/tutor";
import { ncertMatch, ncertPassages } from "@/lib/ncert";
import { dispatch, queue } from "@/lib/notify";

export async function sendTutorMessage(sessionId: string | null, subjectId: string | null, text: string): Promise<{ sessionId: string; error?: string }> {
  const u = await requireUser("student");
  const msg = text.trim().slice(0, 2000);
  if (!msg) return { sessionId: sessionId ?? "", error: "Type a question first." };

  // 1) load context & persist the student's message
  const ctx = await db(u, async (tx) => {
    const inst = await tx.one<{ tutor_enabled: boolean }>("select tutor_enabled from institutions where id = $1", [u.institutionId]);
    if (!inst?.tutor_enabled) return null;
    let sid = sessionId;
    if (sid && !(await tx.one("select 1 from tutor_sessions where id = $1 and student_id = $2", [sid, u.id]))) sid = null;
    if (!sid) {
      const r = await tx.one<{ id: string }>(
        "insert into tutor_sessions (institution_id, student_id, subject_id, title) values ($1,$2,$3,$4) returning id",
        [u.institutionId, u.id, subjectId || null, msg.slice(0, 60) + (msg.length > 60 ? "…" : "")],
      );
      sid = r!.id;
    }
    const verdict = screen(msg);
    await tx.q("insert into tutor_messages (institution_id, session_id, student_id, role, content, flag_reason) values ($1,$2,$3,'student',$4,$5)",
      [u.institutionId, sid, u.id, msg, verdict.ok ? null : verdict.reason]);
    const history = await tx.q<{ role: "student" | "tutor"; content: string }>("select role, content from tutor_messages where session_id = $1 order by created_at", [sid]);
    const sess = await tx.one<{ subject: string | null; subject_grade: string | null }>("select s.name as subject, s.grade as subject_grade from tutor_sessions ts left join subjects s on s.id = ts.subject_id where ts.id = $1", [sid]);
    const prof = await tx.one<{ grade: string; kind: "school" | "college"; section_id: string }>(
      "select s.grade, i.kind, s.id as section_id from student_profiles sp join sections s on s.id = sp.section_id join institutions i on i.id = sp.institution_id where sp.user_id = $1", [u.id]);
    const weak = await tx.q<{ name: string }>(
      "select t.name from topic_mastery m join topics t on t.id = m.topic_id where m.student_id = $1 order by m.mastery limit 3", [u.id]);
    return { sid, verdict, history, subject: sess?.subject ?? null, subjectGrade: sess?.subject_grade ?? null, prof, weak: weak.map((w) => w.name) };
  });
  if (!ctx) return { sessionId: sessionId ?? "", error: "The AI tutor is switched off by your school." };

  // 2) reply (outside the DB transaction)
  let reply: string;
  if (!ctx.verdict.ok) {
    reply = safeReplyFor(ctx.verdict.reason);
  } else {
    // Ground the tutor in the student's NCERT textbook (classes 9–12) when the subject maps to a book.
    const book = ncertMatch(ctx.subject ?? "", ctx.subjectGrade ?? ctx.prof?.grade ?? "");
    const recent = ctx.history.filter((h) => h.role === "student").slice(-2).map((h) => h.content).join(" ");
    const reference = book ? ncertPassages(book.cls, book.subjects, recent, 3) : [];
    try {
      reply = await tutorReply(ctx.history, {
        reference,
        firstName: u.name.split(" ")[0], subject: ctx.subject, grade: ctx.prof?.grade ?? "", kind: ctx.prof?.kind ?? "school",
        weakTopics: ctx.weak, language: u.lang,
      });
    } catch (e) {
      return { sessionId: ctx.sid, error: `Tutor unavailable: ${(e as Error).message}` };
    }
    const out = screen(reply);
    if (!out.ok) reply = safeReplyFor(out.reason);
  }

  // 3) persist reply; flag + alert teachers on safety events
  await db(u, async (tx) => {
    await tx.q("insert into tutor_messages (institution_id, session_id, student_id, role, content) values ($1,$2,$3,'tutor',$4)", [u.institutionId, ctx.sid, u.id, reply]);
    if (!ctx.verdict.ok) {
      await tx.q("update tutor_sessions set flagged = true where id = $1", [ctx.sid]);
      await audit(u, tx, "tutor.flagged", { session: ctx.sid, reason: ctx.verdict.reason });
      const staff = await tx.q<{ id: string }>(
        `select distinct ta.teacher_id as id from teacher_assignments ta where ta.section_id = $1
         union select u.id from users u join sections s on s.branch_id = u.branch_id where s.id = $1 and u.role in ('principal', 'hod')`,
        [ctx.prof?.section_id],
      );
      for (const s of staff)
        await queue(tx, { institutionId: u.institutionId, recipientId: s.id, channel: "app", subject: `Safety alert (${ctx.verdict.reason})`, body: `${u.name}'s AI tutor chat was flagged for "${ctx.verdict.reason}". Please review: /app/tutor-logs/${ctx.sid}` });
    }
  });
  if (!ctx.verdict.ok) await dispatch(u.institutionId);
  revalidatePath("/app/tutor");
  return { sessionId: ctx.sid };
}
