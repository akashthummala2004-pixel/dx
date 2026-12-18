import "server-only";
import type { Tx } from "./db";

export const MASTERY_ALERT = 55; // % below which a sub-topic triggers a revision alert

export interface Cell { rowId: string; topicId: string; mastery: number | null; n: number }
export interface TopicCol { id: string; name: string; chapter: string; covered?: boolean }

export async function subtopics(tx: Tx, subjectId: string): Promise<TopicCol[]> {
  return tx.q<TopicCol>(
    `select t.id, t.name, c.name as chapter from topics t join topics c on c.id = t.parent_id
     where t.subject_id = $1 order by c.position, t.position`,
    [subjectId],
  );
}

/** Section × sub-topic average mastery. */
export async function sectionHeatmap(tx: Tx, subjectId: string, sectionIds: string[]) {
  const [topics, rows, cells] = await Promise.all([
    subtopics(tx, subjectId),
    tx.q<{ id: string; label: string; branch: string; students: number }>(
      `select s.id, s.grade || ' ' || s.name as label, b.name as branch,
              (select count(*) from student_profiles sp where sp.section_id = s.id)::int as students
       from sections s join branches b on b.id = s.branch_id
       where s.id = any($1::uuid[])
         and exists (select 1 from teacher_assignments ta where ta.section_id = s.id and ta.subject_id = $2)
       order by b.name, s.grade, s.name`,
      [sectionIds, subjectId],
    ),
    tx.q<Cell>(
      `select sp.section_id as "rowId", m.topic_id as "topicId", round(avg(m.mastery))::int as mastery, count(*)::int as n
       from topic_mastery m join student_profiles sp on sp.user_id = m.student_id
       join topics t on t.id = m.topic_id
       where t.subject_id = $1 and sp.section_id = any($2::uuid[])
       group by sp.section_id, m.topic_id`,
      [subjectId, sectionIds],
    ),
  ]);
  return { topics, rows, cells };
}

/** Student × sub-topic mastery for one section. */
export async function studentHeatmap(tx: Tx, subjectId: string, sectionId: string) {
  const [topics, rows, cells, covered] = await Promise.all([
    subtopics(tx, subjectId),
    tx.q<{ id: string; label: string; roll: string }>(
      `select u.id, u.name as label, sp.roll_no as roll from student_profiles sp join users u on u.id = sp.user_id
       where sp.section_id = $1 order by sp.roll_no`,
      [sectionId],
    ),
    tx.q<Cell>(
      `select m.student_id as "rowId", m.topic_id as "topicId", m.mastery, m.attempts as n
       from topic_mastery m join student_profiles sp on sp.user_id = m.student_id join topics t on t.id = m.topic_id
       where sp.section_id = $1 and t.subject_id = $2`,
      [sectionId, subjectId],
    ),
    tx.q<{ topic_id: string }>("select topic_id from syllabus_progress where section_id = $1", [sectionId]),
  ]);
  const cov = new Set(covered.map((c) => c.topic_id));
  return { topics: topics.map((t) => ({ ...t, covered: cov.has(t.id) })), rows, cells };
}

/** Weak sub-topics per section, worst first: the "revise before next class" list. */
export async function revisionAlerts(tx: Tx, sectionIds: string[], subjectIds?: string[] | null) {
  // Aggregate first (materialized, computed once), then attach labels: under RLS the planner
  // underestimates row counts and would otherwise re-run the aggregate inside a nested loop.
  return tx.q<{
    section_id: string; section: string; branch: string; subject_id: string; subject: string;
    topic_id: string; topic: string; chapter: string; mastery: number; struggling: number; students: number;
  }>(
    `with m as materialized (
       select sp.section_id, r.student_id, r.topic_id, round(100.0 * sum(r.score) / nullif(sum(r.max_score), 0))::int as mastery
       from responses r join student_profiles sp on sp.user_id = r.student_id
       where sp.section_id = any($1::uuid[]) and r.topic_id is not null
       group by sp.section_id, r.student_id, r.topic_id
     ),
     g as materialized (
       select section_id, topic_id, round(avg(mastery))::int as mastery,
              sum(case when mastery < 50 then 1 else 0 end)::int as struggling, count(*)::int as students
       from m group by section_id, topic_id having avg(mastery) < ${MASTERY_ALERT}
     )
     select g.section_id, s.grade || ' ' || s.name as section, b.name as branch, sub.id as subject_id, sub.name as subject,
            t.id as topic_id, t.name as topic, c.name as chapter, g.mastery, g.struggling, g.students
     from g
     join sections s on s.id = g.section_id join branches b on b.id = s.branch_id
     join topics t on t.id = g.topic_id join topics c on c.id = t.parent_id
     join subjects sub on sub.id = t.subject_id
     where ($2::uuid[] is null or sub.id = any($2::uuid[]))
       and exists (select 1 from teacher_assignments ta where ta.section_id = g.section_id and ta.subject_id = sub.id)
     order by g.mastery asc limit 40`,
    [sectionIds, subjectIds ?? null],
  );
}

export interface Kpi {
  id: string; label: string; sub?: string;
  students: number; active: number; mastery: number | null; attendance: number | null;
  absentees: number; syllabus: number | null; feeOverdue: number; feeOverdueCount: number;
  /** LearnPlatform-style engagement over the last 14 days (10 school days): */
  access: number | null;      // % of students active on an average school day
  engagement: number | null;  // learning events (answers + tutor messages) per 1,000 students per school day
}

/** School days assumed in the 14-day engagement window (two working weeks). */
export const ENGAGEMENT_DAYS = 10;

/**
 * Drill-down KPIs. level = 'branch' groups by branch, 'section' by section, 'student' by student.
 * All levels are filtered to the visible section ids.
 */
export async function kpis(tx: Tx, level: "branch" | "section" | "student", sectionIds: string[]): Promise<Kpi[]> {
  const key = { branch: "b.id", section: "s.id", student: "u.id" }[level];
  const label = { branch: "b.name", section: "s.grade || ' ' || s.name", student: "u.name" }[level];
  const sub = { branch: "b.city", section: "b.name", student: "'Roll ' || sp.roll_no" }[level];
  return tx.q<Kpi>(
    `with base as (
       select ${key} as id, ${label} as label, ${sub} as sub, sp.user_id as student_id, sp.section_id
       from student_profiles sp join users u on u.id = sp.user_id
       join sections s on s.id = sp.section_id join branches b on b.id = s.branch_id
       where sp.section_id = any($1::uuid[])
     ),
     att as (
       select a.student_id, avg(case when a.status = 'absent' then 0 else 1 end) as pct,
              sum(case when a.status = 'absent' then 1 else 0 end) as absents
       from attendance a where a.date >= current_date - 30 and a.section_id = any($1::uuid[]) group by a.student_id
     ),
     mas as (select student_id, avg(mastery) as m from topic_mastery group by student_id),
     act as (select distinct student_id from responses where answered_at >= now() - interval '21 days'),
     ev as (
       select student_id, count(*) as events, count(distinct d) as days from (
         select student_id, answered_at::date as d from responses where answered_at >= current_date - 14
         union all
         select student_id, created_at::date from tutor_messages where role = 'student' and created_at >= current_date - 14
       ) e group by student_id
     ),
     fee as (
       select student_id, sum(amount) as amt, count(*) as n from fee_invoices
       where status = 'due' and due_date < current_date group by student_id
     ),
     syl as (
       select s.id as section_id,
              (select count(*) from syllabus_progress p where p.section_id = s.id)::numeric
              / nullif((select count(*) from topics t join teacher_assignments ta on ta.subject_id = t.subject_id
                        where ta.section_id = s.id and t.parent_id is not null), 0) as pct
       from sections s where s.id = any($1::uuid[])
     )
     select base.id, min(base.label) as label, min(base.sub) as sub,
            count(distinct base.student_id)::int as students,
            count(distinct act.student_id)::int as active,
            round(avg(mas.m))::int as mastery,
            round(100 * avg(att.pct))::int as attendance,
            count(distinct case when att.absents >= 4 then base.student_id end)::int as absentees,
            round(100 * avg(syl.pct))::int as syllabus,
            coalesce(sum(fee.amt), 0)::int as "feeOverdue",
            count(distinct fee.student_id)::int as "feeOverdueCount",
            round(100.0 * coalesce(sum(ev.days), 0) / nullif(count(distinct base.student_id) * ${ENGAGEMENT_DAYS}, 0))::int as access,
            round(1000.0 * coalesce(sum(ev.events), 0) / nullif(count(distinct base.student_id) * ${ENGAGEMENT_DAYS}, 0))::int as engagement
     from base
     left join att on att.student_id = base.student_id
     left join mas on mas.student_id = base.student_id
     left join act on act.student_id = base.student_id
     left join fee on fee.student_id = base.student_id
     left join syl on syl.section_id = base.section_id
     left join ev on ev.student_id = base.student_id
     group by base.id order by min(base.label)`,
    [sectionIds],
  );
}

/** NBA-style CO and PO attainment for one subject (direct assessment). */
export async function coPoAttainment(tx: Tx, subjectId: string, target = 60) {
  const cos = await tx.q<{ id: string; code: string; description: string; students: number; achieved: number }>(
    `with per as (
       select r.student_id, q.co_id, sum(r.score) / nullif(sum(r.max_score), 0) * 100 as pct
       from responses r join questions q on q.id = r.question_id
       where q.subject_id = $1 and q.co_id is not null group by r.student_id, q.co_id
     )
     select co.id, co.code, co.description,
            count(per.student_id)::int as students,
            sum(case when per.pct >= $2 then 1 else 0 end)::int as achieved
     from course_outcomes co left join per on per.co_id = co.id
     where co.subject_id = $1 group by co.id, co.code, co.description order by co.code`,
    [subjectId, target],
  );
  const coLevels = cos.map((c) => {
    const pct = c.students ? (100 * c.achieved) / c.students : 0;
    const level = pct >= 70 ? 3 : pct >= 60 ? 2 : pct >= 50 ? 1 : 0;
    return { ...c, pct: Math.round(pct), level };
  });
  const map = await tx.q<{ co_id: string; po_id: string; po: string; po_desc: string; level: number }>(
    `select m.co_id, m.po_id, p.code as po, p.description as po_desc, m.level
     from co_po_map m join course_outcomes co on co.id = m.co_id join program_outcomes p on p.id = m.po_id
     where co.subject_id = $1`,
    [subjectId],
  );
  const pos = await tx.q<{ id: string; code: string; description: string }>(
    "select id, code, description from program_outcomes order by length(code), code",
  );
  const poAtt = pos.map((p) => {
    const links = map.filter((m) => m.po_id === p.id);
    const w = links.reduce((s, l) => s + l.level, 0);
    const v = w ? links.reduce((s, l) => s + l.level * (coLevels.find((c) => c.id === l.co_id)?.level ?? 0), 0) / w : null;
    return { ...p, attainment: v == null ? null : Math.round(v * 100) / 100 };
  });
  return { cos: coLevels, map, pos: poAtt, target };
}

export function masteryColor(m: number | null) {
  if (m == null) return "bg-slate-100 text-slate-400";
  if (m < 40) return "bg-red-500 text-white";
  if (m < 55) return "bg-orange-400 text-white";
  if (m < 70) return "bg-amber-200 text-amber-950";
  if (m < 85) return "bg-emerald-300 text-emerald-950";
  return "bg-emerald-600 text-white";
}
