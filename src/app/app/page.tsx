import Link from "next/link";
import { redirect } from "next/navigation";
import { requireUser, db, isLeader, visibleSectionIds } from "@/lib/auth";
import { kpis, masteryColor, revisionAlerts } from "@/lib/analytics";
import { riskFor } from "@/lib/risk";
import { RiskCard } from "@/components/risk-card";
import { attendanceSummary, sectionSubjects, studentContext, studentMastery } from "@/lib/queries";
import { Feed, FEED_FILTERS } from "@/components/feed";
import { childFeed } from "@/lib/feed";
import { DAYS, EVENT_KINDS, schoolPeriods, todayDow, todayIST } from "@/lib/school";
import type { Tx } from "@/lib/db";
import { Badge, Card, Empty, Markdown, MasteryCell, Notice, PageHeader, Stat, fmtDate, pct } from "@/components/ui";

export default async function Home({ searchParams }: { searchParams: Promise<{ denied?: string; feed?: string }> }) {
  const u = await requireUser();
  const { denied, feed } = await searchParams;
  if (isLeader(u.role) && !denied) redirect("/app/overview");
  const banner = denied ? <div className="mb-4"><Notice tone="amber">You don&apos;t have access to that page.</Notice></div> : null;

  if (u.role === "teacher") return <>{banner}<TeacherHome /></>;
  if (u.role === "student") return <>{banner}<StudentHome /></>;
  if (u.role === "parent") return <>{banner}<ParentHome filter={FEED_FILTERS.some(([k]) => k === feed) ? feed! : "all"} /></>;
  return <>{banner}<Link className="btn-primary" href="/app/overview">Go to overview</Link></>;
}

async function TeacherHome() {
  const u = await requireUser("teacher");
  const { stats, alerts, flagged, drafts, risk } = await db(u, async (tx) => {
    const ids = await visibleSectionIds(u, tx);
    const [stats, alerts, flagged, drafts, risk] = await Promise.all([
      kpis(tx, "section", ids),
      revisionAlerts(tx, ids, (await tx.q<{ id: string }>("select distinct subject_id as id from teacher_assignments where teacher_id = $1", [u.id])).map((r) => r.id)),
      tx.q<{ n: number }>(
        `select count(*)::int as n from tutor_sessions ts join student_profiles sp on sp.user_id = ts.student_id
         where ts.flagged and sp.section_id = any($1::uuid[])`, [ids]),
      tx.q<{ n: number }>("select count(*)::int as n from questions where status = 'draft' and created_by = $1", [u.id]),
      riskFor(tx, ids),
    ]);
    return { stats, alerts, flagged: flagged[0].n, drafts: drafts[0].n, risk };
  });
  const students = stats.reduce((s, k) => s + k.students, 0);
  const avg = (f: (k: (typeof stats)[0]) => number | null) => {
    const v = stats.filter((k) => f(k) != null);
    return v.length ? Math.round(v.reduce((s, k) => s + f(k)! * k.students, 0) / v.reduce((s, k) => s + k.students, 0)) : null;
  };
  return (
    <>
      <PageHeader title={`Good day, ${u.name.split(" (")[0]}`} subtitle="Here's where your classes need you before the next period."
        actions={<><Link href="/app/materials" className="btn-primary">Upload PDF → Quiz</Link><Link href="/app/copilot" className="btn-secondary">Open Co-Pilot</Link></>} />
      <div className="mb-6 grid grid-cols-2 gap-3 lg:grid-cols-5">
        <Stat label="Sections" value={stats.length} />
        <Stat label="Students" value={students} />
        <Stat label="Avg mastery" value={pct(avg((k) => k.mastery))} tone={(avg((k) => k.mastery) ?? 100) < 60 ? "warn" : "good"} />
        <Stat label="Attendance (30d)" value={pct(avg((k) => k.attendance))} />
        <Stat label="Draft questions" value={drafts} hint={<Link className="text-brand-700" href="/app/questions?status=draft">Review →</Link>} />
      </div>
      <TeacherToday />
      {flagged > 0 && <div className="mb-4"><Notice tone="red">{flagged} AI tutor conversation(s) were flagged by safety filters. <Link href="/app/tutor-logs?flagged=1" className="font-semibold underline">Review now</Link></Notice></div>}
      <Card title="Revision alerts: revise before the next class" actions={<Link href="/app/heatmap" className="text-sm text-brand-700">Open heatmap →</Link>}>
        {alerts.length === 0 ? <Empty title="No weak sub-topics right now">Every sub-topic is above the alert threshold.</Empty> : (
          <div className="overflow-x-auto">
            <table className="w-full">
              <thead><tr><th className="th">Section</th><th className="th">Subject › Sub-topic</th><th className="th">Mastery</th><th className="th">Struggling</th><th className="th"></th></tr></thead>
              <tbody className="divide-y divide-slate-100">
                {alerts.slice(0, 8).map((a) => (
                  <tr key={a.section_id + a.topic_id}>
                    <td className="td whitespace-nowrap">{a.section} <span className="text-slate-500">· {a.branch}</span></td>
                    <td className="td"><span className="text-slate-500">{a.subject} › {a.chapter} › </span><b>{a.topic}</b></td>
                    <td className="td w-20"><MasteryCell value={a.mastery} /></td>
                    <td className="td whitespace-nowrap">{a.struggling} / {a.students} students</td>
                    <td className="td whitespace-nowrap text-right">
                      <Link className="btn-secondary !py-1" href={`/app/copilot?kind=remedial&subject=${a.subject_id}&topic=${encodeURIComponent(a.topic)}`}>Remedial plan</Link>{" "}
                      <Link className="btn-ghost !py-1" href={`/app/heatmap?subject=${a.subject_id}&section=${a.section_id}`}>Students</Link>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </Card>
      <RiskCard rows={risk} className="mt-4" />
    </>
  );
}

async function StudentHome() {
  const u = await requireUser("student");
  const data = await db(u, async (tx) => {
    const ctx = await studentContext(tx, u.id);
    if (!ctx) return null;
    const [mastery, subjects, pending, recent, work] = await Promise.all([
      studentMastery(tx, u.id),
      sectionSubjects(tx, ctx.section_id),
      tx.q<{ id: string; title: string; subject: string; due_at: string | null; n: number }>(
        `select a.id, a.title, sub.name as subject, a.due_at, (select count(*) from assessment_questions aq where aq.assessment_id = a.id)::int as n
         from assessments a join subjects sub on sub.id = a.subject_id
         where a.section_id = $1 and a.status = 'published'
           and not exists (select 1 from attempts t where t.assessment_id = a.id and t.student_id = $2 and t.submitted_at is not null)
         order by a.due_at nulls last`,
        [ctx.section_id, u.id],
      ),
      tx.q<{ id: string; title: string; score: number; max_score: number; submitted_at: string }>(
        `select t.id, coalesce(a.title, 'Practice: ' || sub.name) as title, t.score, t.max_score, t.submitted_at
         from attempts t left join assessments a on a.id = t.assessment_id join subjects sub on sub.id = t.subject_id
         where t.student_id = $1 and t.submitted_at is not null order by t.submitted_at desc limit 5`,
        [u.id],
      ),
      tx.q<{ id: string; title: string; subject: string; due_at: string | null }>(
        `select a.id, a.title, sub.name as subject, a.due_at from assignments a join subjects sub on sub.id = a.subject_id
         where a.section_id = $1 and a.status = 'published'
           and not exists (select 1 from submissions x where x.assignment_id = a.id and x.student_id = $2)
         order by a.due_at nulls last`,
        [ctx.section_id, u.id],
      ),
    ]);
    return { ctx, mastery, subjects, pending, recent, work };
  });
  if (!data) return <Empty title="Your student profile isn't set up yet." />;
  const weak = [...data.mastery].sort((a, b) => a.mastery - b.mastery).slice(0, 4);
  return (
    <>
      <PageHeader title={`Hi ${u.name.split(" ")[0]}!`} subtitle={`${data.ctx.section} · ${data.ctx.branch} · Roll ${data.ctx.roll_no}`}
        actions={<><Link href="/app/practice" className="btn-primary">Practise weak topics</Link><Link href="/app/tutor" className="btn-secondary">Ask the AI tutor</Link></>} />
      <div className="grid gap-4 lg:grid-cols-3">
        <Card title="Tests & assignments to do" className="lg:col-span-2">
          {data.pending.length + data.work.length === 0 ? <Empty title="You're all caught up 🎉" /> : (
            <ul className="divide-y divide-slate-100">
              {data.work.map((a) => (
                <li key={a.id} className="flex items-center justify-between py-2">
                  <div><div className="font-medium">{a.title}</div><div className="text-xs text-slate-500">Assignment · {a.subject}{a.due_at ? ` · due ${fmtDate(a.due_at)}` : ""}</div></div>
                  <Link href={`/app/assignments/${a.id}`} className="btn-primary">Hand in</Link>
                </li>
              ))}
              {data.pending.map((a) => (
                <li key={a.id} className="flex items-center justify-between py-2">
                  <div><div className="font-medium">{a.title}</div><div className="text-xs text-slate-500">{a.subject} · {a.n} questions · due {fmtDate(a.due_at)}</div></div>
                  <Link href={`/app/assessments/${a.id}/take`} className="btn-primary">Start</Link>
                </li>
              ))}
            </ul>
          )}
        </Card>
        <Card title="Practise these next">
          {weak.length === 0 ? <p className="text-sm text-slate-600">Take a test or a practice round and your weakest topics will show up here.</p> : (
            <>
              <p className="mb-3 text-xs text-slate-500">Your lowest-scoring topics. The % is how many questions on that topic you&apos;ve got right.</p>
              <ul className="grid gap-3">
                {weak.map((w) => (
                  <li key={w.topic_id} className="flex items-center gap-3">
                    <div className="w-14 shrink-0"><MasteryCell value={w.mastery} label={`${w.mastery}%`} /></div>
                    <div className="min-w-0 flex-1 text-sm">
                      <div className="truncate font-medium" title={w.topic}>{w.topic}</div>
                      <div className="truncate text-xs text-slate-500">{w.subject} · {w.attempts} question{w.attempts === 1 ? "" : "s"} tried</div>
                    </div>
                    <Link href={`/app/practice?subject=${w.subject_id}`} className="btn-secondary shrink-0 !px-2.5 !py-1 text-xs">Practise</Link>
                  </li>
                ))}
              </ul>
            </>
          )}
        </Card>
        <Card title="How well I know each topic" className="lg:col-span-2">
          <div className="mb-4 flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-slate-600">
            <span>Each box is one topic you&apos;ve been tested on, with your score %.</span>
            {([["Strong", [90], "85%+"], ["Good", [75], "70–84%"], ["Getting there", [45, 60], "40–69%"], ["Needs practice", [20], "under 40%"]] as const).map(([l, vs, r]) => (
              <span key={l} className="flex items-center gap-1.5">
                {vs.map((v) => <span key={v} className={`inline-block h-3 w-4 rounded ${masteryColor(v)}`} />)}
                <b className="font-medium">{l}</b> {r}
              </span>
            ))}
          </div>
          {data.subjects.map((s) => {
            const rows = data.mastery.filter((m) => m.subject_id === s.id);
            const avgM = rows.length ? Math.round(rows.reduce((n, r) => n + r.mastery, 0) / rows.length) : null;
            return (
              <div key={s.id} className="mb-5">
                <div className="mb-2 flex flex-wrap items-baseline justify-between gap-2 text-sm">
                  <span className="font-semibold">{s.name} <span className="font-normal text-slate-500">· {s.teacher}</span></span>
                  {avgM != null && <span className="text-xs text-slate-500">Overall <b className="text-slate-700">{avgM}%</b> across {rows.length} topic{rows.length === 1 ? "" : "s"}</span>}
                </div>
                <div className="grid grid-cols-2 gap-2 sm:grid-cols-3 xl:grid-cols-4">
                  {rows.map((r) => (
                    <div key={r.topic_id} className="min-w-0">
                      <MasteryCell value={r.mastery} label={`${r.mastery}%`} title={`${r.chapter} › ${r.topic}: ${r.mastery}%`} />
                      <div className="mt-1 line-clamp-2 text-[11px] leading-tight text-slate-600" title={`${r.chapter} › ${r.topic}`}>{r.topic}</div>
                    </div>
                  ))}
                  {rows.length === 0 && <span className="col-span-full text-sm text-slate-500">Not tested yet.</span>}
                </div>
              </div>
            );
          })}
        </Card>
        <Card title="Recent results">
          <ul className="grid gap-3 text-sm">
            {data.recent.map((r) => {
              const p = Number(r.max_score) ? Math.round((Number(r.score) / Number(r.max_score)) * 100) : 0;
              return (
                <li key={r.id} className="flex items-center gap-3">
                  <div className="min-w-0 flex-1">
                    <div className="line-clamp-2 leading-snug" title={r.title}>{r.title}</div>
                    <div className="text-xs text-slate-500">{fmtDate(r.submitted_at)} · {Number(r.score)} of {Number(r.max_score)} right</div>
                  </div>
                  <div className="w-14 shrink-0"><MasteryCell value={p} label={`${p}%`} /></div>
                </li>
              );
            })}
            {data.recent.length === 0 && <li className="text-slate-500">No tests taken yet.</li>}
          </ul>
        </Card>
      </div>
    </>
  );
}

async function ParentHome({ filter }: { filter: string }) {
  const u = await requireUser("parent");
  const children = await db(u, async (tx) => {
    const kids = await tx.q<{ user_id: string }>("select user_id from student_profiles where guardian_id = $1", [u.id]);
    return Promise.all(
      kids.map(async (k) => {
        const [ctx, mastery, att, notes] = await Promise.all([
          studentContext(tx, k.user_id),
          studentMastery(tx, k.user_id),
          attendanceSummary(tx, k.user_id),
          tx.q<{ id: string; subject: string | null; body: string; created_at: string }>(
            "select id, subject, body, created_at from notifications where recipient_id = $1 order by created_at desc limit 3", [u.id]),
        ]);
        const feed = await childFeed(tx, u.id, { id: k.user_id, section_id: ctx!.section_id });
        return { ctx: ctx!, mastery, att: att!, notes, feed };
      }),
    );
  });
  if (!children.length) return <Empty title="No student is linked to your account yet." />;
  return (
    <>
      <ParentUpcoming />
      {children.map(({ ctx, mastery, att, notes, feed }) => {
        const bySubject = Object.values(
          mastery.reduce<Record<string, { subject: string; sum: number; n: number; weak: string[] }>>((acc, m) => {
            const s = (acc[m.subject_id] ??= { subject: m.subject, sum: 0, n: 0, weak: [] });
            s.sum += m.mastery; s.n++;
            if (m.mastery < 55) s.weak.push(m.topic);
            return acc;
          }, {}),
        );
        const attPct = att.days ? Math.round((100 * (att.present + att.late)) / att.days) : null;
        return (
          <div key={ctx.id}>
            <PageHeader title={ctx.name} subtitle={`${ctx.section} · ${ctx.branch} · Roll ${ctx.roll_no}`}
              actions={<><Link href={`/app/exams/report/${ctx.id}`} className="btn-secondary">Report card</Link><Link href="/app/leave" className="btn-secondary">Apply for leave</Link><Link href="/app/messages" className="btn-primary">Message teacher</Link></>} />
            <ChildToday studentId={ctx.id} sectionId={ctx.section_id} />
            <div className="mb-4 grid grid-cols-2 gap-3 lg:grid-cols-4">
              <Stat label="Attendance (30 days)" value={pct(attPct)} tone={(attPct ?? 100) < 85 ? "bad" : "good"} hint={`${att.absent} absent · ${att.late} late`} />
              {bySubject.map((s) => <Stat key={s.subject} label={s.subject} value={pct(Math.round(s.sum / s.n))} hint={s.weak.length ? `Needs help: ${s.weak.slice(0, 2).join(", ")}` : "On track"} tone={s.sum / s.n < 60 ? "warn" : "good"} />)}
            </div>
            <div className="grid items-start gap-4 lg:grid-cols-3">
              <section className="min-w-0 lg:col-span-2">
                <h2 className="mb-3 font-display text-lg font-semibold">What&apos;s new about {ctx.name.split(" ")[0]}</h2>
                <Feed items={feed} filter={filter} />
              </section>
              <Card title="School alerts" actions={<Link href="/app/notifications" className="text-sm text-brand-700">All →</Link>}>
                {notes.length === 0 ? <p className="text-sm text-slate-600">No alerts yet.</p> : notes.map((n) => (
                  <div key={n.id} className="mb-3 border-b border-slate-100 pb-3 last:border-0">
                    <div className="text-xs text-slate-500">{fmtDate(n.created_at)}</div>
                    {n.subject && <div className="font-medium">{n.subject}</div>}
                    <div className="text-sm"><Markdown text={n.body} /></div>
                  </div>
                ))}
              </Card>
            </div>
          </div>
        );
      })}
    </>
  );
}


/* ───────── additions: today panels (timetable, homework, exams, leave, messages, calendar) ───────── */

async function TeacherToday() {
  const u = await requireUser("teacher");
  const data = await db(u, async (tx: Tx) => {
    const ids = await visibleSectionIds(u, tx);
    const [periods, slots, leave, unread, sheets, review] = await Promise.all([
      schoolPeriods(tx),
      tx.q<{ period: number; subject: string; section: string; room: string | null }>(
        `select t.period, sub.name as subject, s.grade || ' ' || s.name as section, t.room from timetable_slots t
         join subjects sub on sub.id = t.subject_id join sections s on s.id = t.section_id where t.teacher_id = $1 and t.day = $2 order by t.period`, [u.id, todayDow()]),
      tx.one<{ n: number }>("select count(*)::int as n from leave_requests l join student_profiles sp on sp.user_id = l.student_id where l.status = 'pending' and sp.section_id = any($1::uuid[])", [ids]),
      tx.one<{ n: number }>("select coalesce(sum(staff_unread), 0)::int as n from message_threads where staff_id = $1", [u.id]),
      tx.one<{ n: number }>(
        `select count(*)::int as n from exam_papers p join teacher_assignments ta on ta.section_id = p.section_id and ta.subject_id = p.subject_id and ta.teacher_id = $1
         where p.submitted_at is null`, [u.id]),
      tx.one<{ n: number }>("select count(*)::int as n from submissions x join assignments a on a.id = x.assignment_id where a.created_by = $1 and x.status = 'submitted'", [u.id]),
    ]);
    return { periods, slots, leave: leave!.n, unread: unread!.n, sheets: sheets!.n, review: review!.n };
  });
  const dow = todayDow();
  const todo = [
    data.review && { n: data.review, label: "assignments to review", href: "/app/assignments" },
    data.sheets && { n: data.sheets, label: "exam marks sheets open", href: "/app/exams" },
    data.leave && { n: data.leave, label: "leave requests", href: "/app/leave" },
    data.unread && { n: data.unread, label: "unread parent messages", href: "/app/messages" },
  ].filter(Boolean) as { n: number; label: string; href: string }[];
  return (
    <div className="mb-4 grid gap-4 lg:grid-cols-3">
      <Card title={dow ? `Today · ${DAYS[dow - 1]}` : "Today · Sunday"} className="lg:col-span-2" actions={<Link href="/app/timetable" className="text-sm text-brand-700">Week →</Link>}>
        {data.slots.length === 0 ? <p className="text-sm text-slate-600">{dow ? "No periods on your timetable today." : "No school today."}</p> : (
          <div className="flex flex-wrap gap-2">
            {data.slots.map((s) => (
              <div key={s.period} className="min-w-32 rounded-lg bg-slate-50 px-3 py-2 ring-1 ring-slate-200">
                <div className="text-xs text-slate-500">P{s.period} · {data.periods[s.period - 1]?.start ?? ""}</div>
                <div className="font-medium">{s.section}</div>
                <div className="text-xs text-slate-600">{s.subject}{s.room ? ` · ${s.room}` : ""}</div>
              </div>
            ))}
          </div>
        )}
      </Card>
      <Card title="Waiting for you">
        {todo.length === 0 ? <p className="text-sm text-slate-600">Nothing pending.</p> : (
          <ul className="grid gap-1.5">{todo.map((t) => <li key={t.href}><Link href={t.href} className="flex items-center gap-2 text-sm hover:underline"><Badge tone="amber">{t.n}</Badge>{t.label}</Link></li>)}</ul>
        )}
      </Card>
    </div>
  );
}

async function ChildToday({ studentId, sectionId }: { studentId: string; sectionId: string }) {
  const u = await requireUser("parent");
  const today = todayIST();
  const d = await db(u, async (tx: Tx) => {
    const [att, leave, hw, exam, slots] = await Promise.all([
      tx.one<{ status: string }>("select status from attendance where student_id = $1 and date = $2::date", [studentId, today]),
      tx.one<{ status: string; to_date: string }>("select status, to_char(to_date, 'DD Mon') as to_date from leave_requests where student_id = $1 and $2::date between from_date and to_date order by created_at desc limit 1", [studentId, today]),
      tx.q<{ id: string; title: string; due_at: string | null }>(
        `select a.id, a.title, a.due_at from assignments a where a.section_id = $1 and a.status = 'published'
         and not exists (select 1 from submissions x where x.assignment_id = a.id and x.student_id = $2) order by a.due_at nulls last limit 3`, [sectionId, studentId]),
      tx.one<{ subject: string; exam_date: string; exam: string }>(
        `select sub.name as subject, to_char(p.exam_date, 'YYYY-MM-DD') as exam_date, e.name as exam from exam_papers p join exams e on e.id = p.exam_id join subjects sub on sub.id = p.subject_id
         where p.section_id = $1 and p.exam_date >= $2::date order by p.exam_date, p.start_time limit 1`, [sectionId, today]),
      tx.q<{ period: number; subject: string }>("select t.period, sub.name as subject from timetable_slots t join subjects sub on sub.id = t.subject_id where t.section_id = $1 and t.day = $2 order by t.period", [sectionId, todayDow()]),
    ]);
    return { att, leave, hw, exam, slots };
  });
  const status = d.leave?.status === "approved" ? { t: `On leave until ${d.leave.to_date}`, c: "text-violet-700" }
    : d.att ? { t: d.att.status === "present" ? "Present" : d.att.status === "late" ? "Arrived late" : "Absent", c: d.att.status === "absent" ? "text-red-700" : d.att.status === "late" ? "text-amber-700" : "text-emerald-700" }
    : { t: "Not marked yet", c: "text-slate-500" };
  return (
    <div className="mb-4 grid grid-cols-2 gap-3 lg:grid-cols-4">
      <div className="card px-4 py-3"><div className="text-xs font-semibold uppercase tracking-wide text-slate-500">Today</div><div className={`mt-1 text-lg font-bold ${status.c}`}>{status.t}</div>
        {d.slots.length > 0 && <div className="mt-0.5 truncate text-xs text-slate-500" title={d.slots.map((s) => s.subject).join(", ")}>{d.slots.map((s) => s.subject).join(" · ")}</div>}</div>
      <Link href="/app/assignments" className="card px-4 py-3 hover:ring-brand-200"><div className="text-xs font-semibold uppercase tracking-wide text-slate-500">Homework to hand in</div>
        <div className={`mt-1 text-lg font-bold ${d.hw.length ? "text-amber-700" : "text-emerald-700"}`}>{d.hw.length ? d.hw.length : "All done"}</div>
        {d.hw[0] && <div className="truncate text-xs text-slate-500">{d.hw[0].title}{d.hw[0].due_at ? ` · due ${fmtDate(d.hw[0].due_at)}` : ""}</div>}</Link>
      <Link href="/app/exams" className="card px-4 py-3 hover:ring-brand-200"><div className="text-xs font-semibold uppercase tracking-wide text-slate-500">Next exam</div>
        <div className="mt-1 text-lg font-bold">{d.exam ? d.exam.subject : "None scheduled"}</div>
        {d.exam && <div className="truncate text-xs text-slate-500">{new Date(d.exam.exam_date).toLocaleDateString("en-IN", { weekday: "short", day: "numeric", month: "short" })} · {d.exam.exam}</div>}</Link>
      <Link href="/app/timetable" className="card px-4 py-3 hover:ring-brand-200"><div className="text-xs font-semibold uppercase tracking-wide text-slate-500">Timetable</div>
        <div className="mt-1 text-lg font-bold">{d.slots.length ? `${d.slots.length} periods today` : "Open week"}</div><div className="text-xs text-slate-500">Class schedule →</div></Link>
    </div>
  );
}

async function ParentUpcoming() {
  const u = await requireUser("parent");
  const d = await db(u, async (tx: Tx) => {
    const [events, unread] = await Promise.all([
      tx.q<{ kind: string; title: string; start_date: string }>(
        `select e.kind, e.title, to_char(e.start_date, 'YYYY-MM-DD') as start_date from school_events e
         where e.audience in ('all', 'parents') and e.end_date >= $2::date
           and (e.branch_id is null or e.branch_id in (select s.branch_id from student_profiles sp join sections s on s.id = sp.section_id where sp.guardian_id = $1))
         order by e.start_date limit 4`, [u.id, todayIST()]),
      tx.one<{ n: number }>("select coalesce(sum(parent_unread), 0)::int as n from message_threads where parent_id = $1", [u.id]),
    ]);
    return { events, unread: unread!.n };
  });
  if (!d.events.length && !d.unread) return null;
  return (
    <div className="mb-6 flex flex-wrap items-center gap-2 rounded-xl bg-white px-4 py-3 ring-1 ring-slate-200">
      {d.unread > 0 && <Link href="/app/messages" className="mr-2 text-sm font-semibold text-brand-700 hover:underline">{d.unread} new message{d.unread > 1 ? "s" : ""} from school →</Link>}
      {d.events.map((e, i) => (
        <Link key={i} href="/app/calendar" className={`rounded-md px-2 py-1 text-xs font-medium ${EVENT_KINDS[e.kind]?.tone}`}>
          {new Date(e.start_date).toLocaleDateString("en-IN", { day: "numeric", month: "short" })} · {e.title}
        </Link>
      ))}
    </div>
  );
}
