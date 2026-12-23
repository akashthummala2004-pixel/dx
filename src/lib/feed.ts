import type { Tx } from "@/lib/db";

/** One entry in a parent's home feed: something that happened about their child or their child's school. */
export type FeedItem = {
  id: string;
  at: string; // ISO timestamp, used for ordering
  kind: "notice" | "homework" | "marked" | "test" | "score" | "results" | "attendance" | "leave" | "message" | "event";
  title: string;
  body?: string | null;
  meta?: string | null;
  href?: string;
  tone?: "good" | "warn" | "bad";
};

export const FEED_KINDS: Record<FeedItem["kind"], { label: string; icon: string; group: "school" | "academics" | "attendance" | "messages" }> = {
  notice: { label: "Announcement", icon: "📣", group: "school" },
  event: { label: "Calendar", icon: "📅", group: "school" },
  homework: { label: "Homework set", icon: "📝", group: "academics" },
  marked: { label: "Homework marked", icon: "✅", group: "academics" },
  test: { label: "New test", icon: "🧪", group: "academics" },
  score: { label: "Test result", icon: "📊", group: "academics" },
  results: { label: "Exam results", icon: "🏅", group: "academics" },
  attendance: { label: "Attendance", icon: "🕘", group: "attendance" },
  leave: { label: "Leave", icon: "🗓️", group: "attendance" },
  message: { label: "Message", icon: "💬", group: "messages" },
};

const DAYS_BACK = 45;
const pctOf = (a: number, b: number) => (b ? Math.round((100 * a) / b) : 0);

/** Everything worth telling a parent about one child, newest first. Runs inside the parent's RLS transaction. */
export async function childFeed(tx: Tx, parentId: string, child: { id: string; section_id: string }, limit = 40): Promise<FeedItem[]> {
  const since = `now() - interval '${DAYS_BACK} days'`;
  const [notices, events, homework, marked, tests, scores, results, attendance, leave, messages] = await Promise.all([
    tx.q<{ id: string; title: string; body: string; at: string; author: string | null }>(
      `select n.id, n.title, n.body, n.created_at as at, a.name as author
       from notices n left join users a on a.id = n.created_by join sections s on s.id = $1
       where n.audience in ('all', 'parents') and n.created_at > ${since}
         and (n.section_id is null or n.section_id = s.id) and (n.branch_id is null or n.branch_id = s.branch_id)`, [child.section_id]),
    tx.q<{ id: string; title: string; kind: string; description: string | null; at: string; start_date: string; end_date: string }>(
      `select e.id, e.title, e.kind, e.description, e.created_at as at, to_char(e.start_date, 'YYYY-MM-DD') as start_date, to_char(e.end_date, 'YYYY-MM-DD') as end_date
       from school_events e join sections s on s.id = $1
       where e.audience in ('all', 'parents') and e.created_at > ${since} and (e.branch_id is null or e.branch_id = s.branch_id)`, [child.section_id]),
    tx.q<{ id: string; title: string; subject: string; teacher: string | null; due_at: string | null; at: string; done: boolean }>(
      `select a.id, a.title, sub.name as subject, t.name as teacher, a.due_at, a.created_at as at,
              exists (select 1 from submissions x where x.assignment_id = a.id and x.student_id = $2) as done
       from assignments a join subjects sub on sub.id = a.subject_id left join users t on t.id = a.created_by
       where a.section_id = $1 and a.status <> 'draft' and a.created_at > ${since}`, [child.section_id, child.id]),
    tx.q<{ id: string; assignment_id: string; title: string; subject: string; marks: number; max_marks: number; feedback: string | null; at: string }>(
      `select x.id, a.id as assignment_id, a.title, sub.name as subject, x.marks, a.max_marks, x.feedback, x.returned_at as at
       from submissions x join assignments a on a.id = x.assignment_id join subjects sub on sub.id = a.subject_id
       where x.student_id = $1 and x.status = 'returned' and x.returned_at > ${since}`, [child.id]),
    tx.q<{ id: string; title: string; subject: string; due_at: string | null; at: string }>(
      `select a.id, a.title, sub.name as subject, a.due_at, a.created_at as at
       from assessments a join subjects sub on sub.id = a.subject_id
       where a.section_id = $1 and a.status <> 'draft' and a.created_at > ${since}`, [child.section_id]),
    tx.q<{ id: string; title: string; subject: string; score: number; max_score: number; at: string }>(
      `select t.id, coalesce(a.title, 'Practice') as title, sub.name as subject, t.score, t.max_score, t.submitted_at as at
       from attempts t left join assessments a on a.id = t.assessment_id join subjects sub on sub.id = t.subject_id
       where t.student_id = $1 and t.mode = 'assessment' and t.submitted_at > ${since}`, [child.id]),
    tx.q<{ id: string; name: string; at: string }>(
      `select e.id, e.name, e.published_at as at from exams e
       where e.status = 'published' and e.published_at > ${since}
         and exists (select 1 from exam_papers p where p.exam_id = e.id and p.section_id = $1)`, [child.section_id]),
    tx.q<{ date: string; status: string }>(
      `select to_char(date, 'YYYY-MM-DD') as date, status from attendance
       where student_id = $1 and status <> 'present' and date > (now() - interval '${DAYS_BACK} days')::date`, [child.id]),
    tx.q<{ id: string; status: string; from_date: string; to_date: string; note: string | null; at: string }>(
      `select id, status, to_char(from_date, 'DD Mon') as from_date, to_char(to_date, 'DD Mon') as to_date, decision_note as note, decided_at as at
       from leave_requests where student_id = $1 and status <> 'pending' and decided_at > ${since}`, [child.id]),
    tx.q<{ id: string; thread_id: string; subject: string; body: string; sender: string | null; at: string }>(
      `select distinct on (m.thread_id) m.id, m.thread_id, th.subject, m.body, u.name as sender, m.created_at as at
       from messages m join message_threads th on th.id = m.thread_id left join users u on u.id = m.sender_id
       where th.parent_id = $1 and th.student_id = $2 and m.sender_id is distinct from $1 and m.created_at > ${since}
       order by m.thread_id, m.created_at desc`, [parentId, child.id]),
  ]);

  const fmtDay = (d: string) => new Date(d).toLocaleDateString("en-IN", { weekday: "short", day: "numeric", month: "short" });
  const items: FeedItem[] = [
    ...notices.map((n): FeedItem => ({ id: `n${n.id}`, at: n.at, kind: "notice", title: n.title, body: n.body, meta: n.author ? `from ${n.author}` : null, href: "/app/notices" })),
    ...events.map((e): FeedItem => ({
      id: `e${e.id}`, at: e.at, kind: "event", title: e.title, body: e.description,
      meta: e.start_date === e.end_date ? fmtDay(e.start_date) : `${fmtDay(e.start_date)} – ${fmtDay(e.end_date)}`, href: "/app/calendar",
    })),
    ...homework.map((h): FeedItem => ({
      id: `h${h.id}`, at: h.at, kind: "homework", title: `${h.subject}: ${h.title}`,
      meta: [h.teacher, h.due_at ? `due ${fmtDay(h.due_at)}` : null, h.done ? "handed in" : null].filter(Boolean).join(" · "),
      href: `/app/assignments/${h.id}`, tone: h.done ? "good" : undefined,
    })),
    ...marked.map((m): FeedItem => {
      const p = pctOf(Number(m.marks), Number(m.max_marks));
      return { id: `m${m.id}`, at: m.at, kind: "marked", title: `${m.subject}: ${m.title}`, body: m.feedback, meta: `${Number(m.marks)} / ${Number(m.max_marks)} marks (${p}%)`,
        href: `/app/assignments/${m.assignment_id}`, tone: p >= 70 ? "good" : p < 40 ? "bad" : "warn" };
    }),
    ...tests.map((t): FeedItem => ({ id: `t${t.id}`, at: t.at, kind: "test", title: `${t.subject}: ${t.title}`, meta: t.due_at ? `due ${fmtDay(t.due_at)}` : null, href: "/app/assessments" })),
    ...scores.map((s): FeedItem => {
      const p = pctOf(Number(s.score), Number(s.max_score));
      return { id: `s${s.id}`, at: s.at, kind: "score", title: `${s.subject}: ${s.title}`, meta: `${Number(s.score)} of ${Number(s.max_score)} right (${p}%)`, tone: p >= 70 ? "good" : p < 40 ? "bad" : "warn" };
    }),
    ...results.map((r): FeedItem => ({ id: `r${r.id}`, at: r.at, kind: "results", title: `${r.name} results are out`, meta: "Open the report card", href: `/app/exams/report/${child.id}`, tone: "good" })),
    ...attendance.map((a): FeedItem => ({
      id: `a${a.date}`, at: `${a.date}T09:30:00+05:30`, kind: "attendance", title: a.status === "absent" ? `Absent on ${fmtDay(a.date)}` : `Arrived late on ${fmtDay(a.date)}`,
      href: "/app/leave", tone: a.status === "absent" ? "bad" : "warn",
    })),
    ...leave.map((l): FeedItem => ({
      id: `l${l.id}`, at: l.at, kind: "leave", title: `Leave ${l.status}: ${l.from_date}${l.from_date === l.to_date ? "" : ` – ${l.to_date}`}`, body: l.note,
      href: "/app/leave", tone: l.status === "approved" ? "good" : "bad",
    })),
    ...messages.map((m): FeedItem => ({ id: `g${m.id}`, at: m.at, kind: "message", title: m.subject, body: m.body, meta: m.sender ? `from ${m.sender}` : null, href: `/app/messages/${m.thread_id}` })),
  ];
  return items.sort((a, b) => new Date(b.at).getTime() - new Date(a.at).getTime()).slice(0, limit);
}
