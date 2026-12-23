import "server-only";
import type { Tx } from "./db";
import { gradeFor, gradingScale, type GradeBand } from "./school";

export type PaperCol = { id: string; subject: string; max: number; pass: number; submitted: boolean };
export type StudentResult = {
  id: string; name: string; roll_no: string;
  cells: Record<string, { marks: number | null; absent: boolean; grade: string | null }>;
  total: number; max: number; pct: number | null; grade: string | null; passed: boolean; rank: number | null; complete: boolean;
};

const r1 = (x: number) => Math.round(x * 10) / 10;

/** Result sheet for one section in one examination. */
export async function sectionResults(tx: Tx, examId: string, sectionId: string, scale?: GradeBand[]) {
  scale ??= await gradingScale(tx);
  const papers = (await tx.q<{ id: string; subject: string; max_marks: number; pass_marks: number; submitted_at: string | null }>(
    `select p.id, s.name as subject, p.max_marks, p.pass_marks, p.submitted_at from exam_papers p join subjects s on s.id = p.subject_id
     where p.exam_id = $1 and p.section_id = $2 order by s.name`, [examId, sectionId]))
    .map((p): PaperCol => ({ id: p.id, subject: p.subject, max: Number(p.max_marks), pass: Number(p.pass_marks), submitted: !!p.submitted_at }));
  const students = await tx.q<{ id: string; name: string; roll_no: string }>(
    "select u.id, u.name, sp.roll_no from student_profiles sp join users u on u.id = sp.user_id where sp.section_id = $1 and u.active order by sp.roll_no", [sectionId]);
  const marks = await tx.q<{ paper_id: string; student_id: string; marks: number | null; absent: boolean }>(
    "select paper_id, student_id, marks, absent from exam_marks where paper_id = any($1::uuid[])", [papers.map((p) => p.id)]);
  const byKey = new Map(marks.map((m) => [`${m.paper_id}|${m.student_id}`, m]));
  const rows: StudentResult[] = students.map((s) => {
    let total = 0, max = 0, passed = true, complete = true;
    const cells: StudentResult["cells"] = {};
    for (const p of papers) {
      const m = byKey.get(`${p.id}|${s.id}`);
      const v = m?.marks == null ? null : Number(m.marks);
      if (!m || (v == null && !m.absent)) complete = false;
      if (v != null) total += v;
      max += p.max;
      if (v == null || v < p.pass) passed = false;
      cells[p.id] = { marks: v, absent: !!m?.absent, grade: v == null ? null : gradeFor((100 * v) / p.max, scale)!.grade };
    }
    const pct = max ? r1((100 * total) / max) : null;
    return { ...s, cells, total: r1(total), max, pct, grade: gradeFor(pct, scale)?.grade ?? null, passed: passed && complete, rank: null, complete };
  });
  // standard competition ranking ("1, 2, 2, 4") over complete results
  const ranked = rows.filter((r) => r.complete).sort((a, b) => b.total - a.total);
  ranked.forEach((r, i) => { r.rank = i > 0 && ranked[i - 1].total === r.total ? ranked[i - 1].rank : i + 1; });
  const done = rows.filter((r) => r.complete);
  const summary = {
    students: rows.length,
    complete: done.length,
    avg: done.length ? r1(done.reduce((s, r) => s + (r.pct ?? 0), 0) / done.length) : null,
    passPct: done.length ? Math.round((100 * done.filter((r) => r.passed).length) / done.length) : null,
    subjects: papers.map((p) => {
      const vals = rows.map((r) => r.cells[p.id]?.marks).filter((v): v is number => v != null);
      return { ...p, avg: vals.length ? r1((100 * vals.reduce((a, b) => a + b, 0)) / vals.length / p.max) : null, highest: vals.length ? Math.max(...vals) : null };
    }),
  };
  return { papers, rows, summary };
}

/** Every examination a student sat this year, for the report card. Parents see published ones only (RLS). */
export async function studentExamHistory(tx: Tx, studentId: string, publishedOnly: boolean) {
  const scale = await gradingScale(tx);
  const exams = await tx.q<{ id: string; name: string; start_date: string | null; status: string; section_id: string }>(
    `select distinct e.id, e.name, e.start_date, e.status, p.section_id from exams e join exam_papers p on p.exam_id = e.id
     join student_profiles sp on sp.section_id = p.section_id and sp.user_id = $1
     where ($2::boolean = false or e.status = 'published') order by e.start_date nulls last`, [studentId, publishedOnly]);
  const out = [];
  for (const e of exams) {
    const r = await sectionResults(tx, e.id, e.section_id, scale);
    const me = r.rows.find((x) => x.id === studentId);
    if (me) out.push({ exam: e, papers: r.papers, me, classAvg: r.summary.avg, classSize: r.summary.complete });
  }
  return { scale, exams: out };
}

/**
 * Class average and highest percentage for an exam section. Parents can only read their own
 * child's marks under RLS, so this aggregate runs unscoped, pinned to the institution, and
 * returns numbers only (no other student's identity or marks).
 */
export async function classAggregate(institutionId: string, examId: string, sectionId: string) {
  const { system } = await import("./db");
  return system((tx) => tx.one<{ avg: number | null; highest: number | null; n: number }>(
    `with t as (
       select m.student_id, 100 * sum(coalesce(m.marks, 0)) / sum(p.max_marks) as pct
       from exam_marks m join exam_papers p on p.id = m.paper_id join exams e on e.id = p.exam_id
       where e.institution_id = $1 and e.id = $2 and p.section_id = $3 and e.status = 'published'
       group by m.student_id)
     select round(avg(pct), 1)::float as avg, round(max(pct), 1)::float as highest, count(*)::int as n from t`, [institutionId, examId, sectionId]));
}
