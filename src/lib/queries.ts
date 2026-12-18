import "server-only";
import type { Tx } from "./db";
import type { User } from "./auth";

export async function studentContext(tx: Tx, studentId: string) {
  return tx.one<{ id: string; name: string; section_id: string; section: string; grade: string; branch: string; roll_no: string; guardian_id: string | null }>(
    `select u.id, u.name, sp.section_id, s.grade || ' ' || s.name as section, s.grade, b.name as branch, sp.roll_no, sp.guardian_id
     from users u join student_profiles sp on sp.user_id = u.id join sections s on s.id = sp.section_id join branches b on b.id = s.branch_id
     where u.id = $1`,
    [studentId],
  );
}

/** Subjects taught to a section. */
export async function sectionSubjects(tx: Tx, sectionId: string) {
  return tx.q<{ id: string; name: string; teacher_id: string; teacher: string }>(
    `select sub.id, sub.name, ta.teacher_id, u.name as teacher from teacher_assignments ta
     join subjects sub on sub.id = ta.subject_id join users u on u.id = ta.teacher_id
     where ta.section_id = $1 order by sub.name`,
    [sectionId],
  );
}

/** Subjects the user can author content for (teachers: assigned; leaders: all). */
export async function authorSubjects(u: User, tx: Tx) {
  if (u.role === "teacher")
    return tx.q<{ id: string; name: string; grade: string }>(
      `select distinct sub.id, sub.name, sub.grade from teacher_assignments ta join subjects sub on sub.id = ta.subject_id
       where ta.teacher_id = $1 order by sub.name`,
      [u.id],
    );
  return tx.q<{ id: string; name: string; grade: string }>("select id, name, grade from subjects order by grade, name");
}

export async function teacherSections(u: User, tx: Tx, subjectId?: string) {
  return tx.q<{ id: string; label: string; subject_id: string; subject: string }>(
    `select s.id, s.grade || ' ' || s.name || ' · ' || b.name as label, sub.id as subject_id, sub.name as subject
     from teacher_assignments ta join sections s on s.id = ta.section_id join branches b on b.id = s.branch_id
     join subjects sub on sub.id = ta.subject_id
     where ($1::uuid is null or ta.teacher_id = $1) and ($2::uuid is null or ta.subject_id = $2)
     order by b.name, s.grade, s.name`,
    [u.role === "teacher" ? u.id : null, subjectId ?? null],
  );
}

/** Per-subject mastery and weakest sub-topics for one student. */
export async function studentMastery(tx: Tx, studentId: string) {
  return tx.q<{ subject_id: string; subject: string; topic_id: string; topic: string; chapter: string; mastery: number; attempts: number }>(
    `select sub.id as subject_id, sub.name as subject, t.id as topic_id, t.name as topic, c.name as chapter, m.mastery, m.attempts
     from topic_mastery m join topics t on t.id = m.topic_id join topics c on c.id = t.parent_id join subjects sub on sub.id = t.subject_id
     where m.student_id = $1 order by sub.name, c.position, t.position`,
    [studentId],
  );
}

export async function attendanceSummary(tx: Tx, studentId: string) {
  return tx.one<{ days: number; present: number; absent: number; late: number; recent_absent: string[] }>(
    `select count(*)::int as days,
            sum(case when status = 'present' then 1 else 0 end)::int as present,
            sum(case when status = 'absent' then 1 else 0 end)::int as absent,
            sum(case when status = 'late' then 1 else 0 end)::int as late,
            coalesce(array_agg(to_char(date, 'DD Mon') order by date desc) filter (where status = 'absent'), '{}') as recent_absent
     from attendance where student_id = $1 and date >= current_date - 30`,
    [studentId],
  );
}
