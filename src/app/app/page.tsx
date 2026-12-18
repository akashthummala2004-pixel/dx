import Link from "next/link";
import { redirect } from "next/navigation";
import { requireUser, db, isLeader, visibleSectionIds } from "@/lib/auth";
import { kpis, revisionAlerts } from "@/lib/analytics";
import { riskFor } from "@/lib/risk";
import { RiskCard } from "@/components/risk-card";
import { attendanceSummary, sectionSubjects, studentContext, studentMastery } from "@/lib/queries";
import { PayButton } from "./pay/pay-button";
import { Badge, Card, Empty, Markdown, MasteryCell, Notice, PageHeader, Stat, fmtDate, inr, pct } from "@/components/ui";

export default async function Home({ searchParams }: { searchParams: Promise<{ denied?: string }> }) {
  const u = await requireUser();
  const { denied } = await searchParams;
  if (isLeader(u.role) && !denied) redirect("/app/overview");
  const banner = denied ? <div className="mb-4"><Notice tone="amber">You don&apos;t have access to that page.</Notice></div> : null;

  if (u.role === "teacher") return <>{banner}<TeacherHome /></>;
  if (u.role === "student") return <>{banner}<StudentHome /></>;
  if (u.role === "parent") return <>{banner}<ParentHome /></>;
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
    const [mastery, subjects, pending, recent] = await Promise.all([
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
    ]);
    return { ctx, mastery, subjects, pending, recent };
  });
  if (!data) return <Empty title="Your student profile isn't set up yet." />;
  const weak = [...data.mastery].sort((a, b) => a.mastery - b.mastery).slice(0, 4);
  return (
    <>
      <PageHeader title={`Hi ${u.name.split(" ")[0]}!`} subtitle={`${data.ctx.section} · ${data.ctx.branch} · Roll ${data.ctx.roll_no}`}
        actions={<><Link href="/app/practice" className="btn-primary">Practise weak topics</Link><Link href="/app/tutor" className="btn-secondary">Ask the AI tutor</Link></>} />
      <div className="grid gap-4 lg:grid-cols-3">
        <Card title="Tests to take" className="lg:col-span-2">
          {data.pending.length === 0 ? <Empty title="You're all caught up 🎉" /> : (
            <ul className="divide-y divide-slate-100">
              {data.pending.map((a) => (
                <li key={a.id} className="flex items-center justify-between py-2">
                  <div><div className="font-medium">{a.title}</div><div className="text-xs text-slate-500">{a.subject} · {a.n} questions · due {fmtDate(a.due_at)}</div></div>
                  <Link href={`/app/assessments/${a.id}/take`} className="btn-primary">Start</Link>
                </li>
              ))}
            </ul>
          )}
        </Card>
        <Card title="Focus on these">
          {weak.length === 0 ? <p className="text-sm text-slate-600">Take a test to see your strengths.</p> : (
            <ul className="grid gap-2">
              {weak.map((w) => (
                <li key={w.topic_id} className="flex items-center gap-2">
                  <MasteryCell value={w.mastery} />
                  <div className="text-sm"><div className="font-medium">{w.topic}</div><div className="text-xs text-slate-500">{w.subject} · {w.chapter}</div></div>
                </li>
              ))}
            </ul>
          )}
        </Card>
        <Card title="My mastery by sub-topic" className="lg:col-span-2">
          {data.subjects.map((s) => {
            const rows = data.mastery.filter((m) => m.subject_id === s.id);
            return (
              <div key={s.id} className="mb-4">
                <div className="mb-2 text-sm font-semibold">{s.name} <span className="font-normal text-slate-500">· {s.teacher}</span></div>
                <div className="flex flex-wrap gap-1.5">
                  {rows.map((r) => (
                    <div key={r.topic_id} className="w-28"><MasteryCell value={r.mastery} title={`${r.chapter} › ${r.topic}`} /><div className="mt-0.5 truncate text-[11px] text-slate-600" title={r.topic}>{r.topic}</div></div>
                  ))}
                  {rows.length === 0 && <span className="text-sm text-slate-500">No data yet.</span>}
                </div>
              </div>
            );
          })}
        </Card>
        <Card title="Recent results">
          <ul className="grid gap-2 text-sm">
            {data.recent.map((r) => (
              <li key={r.id} className="flex justify-between gap-2"><span className="truncate">{r.title}</span><b className="tabular-nums">{Number(r.score)}/{Number(r.max_score)}</b></li>
            ))}
            {data.recent.length === 0 && <li className="text-slate-500">Nothing yet.</li>}
          </ul>
        </Card>
      </div>
    </>
  );
}

async function ParentHome() {
  const u = await requireUser("parent");
  const children = await db(u, async (tx) => {
    const kids = await tx.q<{ user_id: string }>("select user_id from student_profiles where guardian_id = $1", [u.id]);
    return Promise.all(
      kids.map(async (k) => {
        const [ctx, mastery, att, fees, notes] = await Promise.all([
          studentContext(tx, k.user_id),
          studentMastery(tx, k.user_id),
          attendanceSummary(tx, k.user_id),
          tx.q<{ id: string; title: string; amount: number; discount: number; due_date: string; status: string; payment_ref: string | null }>(
            "select id, title, amount, discount, due_date, status, payment_ref from fee_invoices where student_id = $1 order by due_date", [k.user_id]),
          tx.q<{ id: string; subject: string | null; body: string; created_at: string }>(
            "select id, subject, body, created_at from notifications where recipient_id = $1 order by created_at desc limit 3", [u.id]),
        ]);
        return { ctx: ctx!, mastery, att: att!, fees, notes };
      }),
    );
  });
  if (!children.length) return <Empty title="No student is linked to your account yet." />;
  return (
    <>
      {children.map(({ ctx, mastery, att, fees, notes }) => {
        const bySubject = Object.values(
          mastery.reduce<Record<string, { subject: string; sum: number; n: number; weak: string[] }>>((acc, m) => {
            const s = (acc[m.subject_id] ??= { subject: m.subject, sum: 0, n: 0, weak: [] });
            s.sum += m.mastery; s.n++;
            if (m.mastery < 55) s.weak.push(m.topic);
            return acc;
          }, {}),
        );
        const attPct = att.days ? Math.round((100 * (att.present + att.late)) / att.days) : null;
        const due = fees.filter((f) => f.status === "due");
        return (
          <div key={ctx.id}>
            <PageHeader title={ctx.name} subtitle={`${ctx.section} · ${ctx.branch} · Roll ${ctx.roll_no}`} />
            <div className="mb-4 grid grid-cols-2 gap-3 lg:grid-cols-4">
              <Stat label="Attendance (30 days)" value={pct(attPct)} tone={(attPct ?? 100) < 85 ? "bad" : "good"} hint={`${att.absent} absent · ${att.late} late`} />
              {bySubject.map((s) => <Stat key={s.subject} label={s.subject} value={pct(Math.round(s.sum / s.n))} hint={s.weak.length ? `Needs help: ${s.weak.slice(0, 2).join(", ")}` : "On track"} tone={s.sum / s.n < 60 ? "warn" : "good"} />)}
            </div>
            <div className="grid gap-4 lg:grid-cols-2">
              <Card title="Messages from school">
                {notes.length === 0 ? <p className="text-sm text-slate-600">No messages yet.</p> : notes.map((n) => (
                  <div key={n.id} className="mb-3 border-b border-slate-100 pb-3 last:border-0">
                    <div className="text-xs text-slate-500">{fmtDate(n.created_at)}</div>
                    {n.subject && <div className="font-medium">{n.subject}</div>}
                    <div className="text-sm"><Markdown text={n.body} /></div>
                  </div>
                ))}
              </Card>
              <Card title="Fees">
                <table className="w-full">
                  <tbody className="divide-y divide-slate-100">
                    {fees.map((f) => (
                      <tr key={f.id}><td className="td">{f.title}</td><td className="td">{fmtDate(f.due_date)}</td>
                        <td className="td tabular-nums">{inr(Number(f.amount) - Number(f.discount))}{Number(f.discount) > 0 && <div className="text-xs text-emerald-700">concession {inr(Number(f.discount))}</div>}</td>
                        <td className="td">{f.status === "paid" ? <Badge tone="green">Paid</Badge> : new Date(f.due_date) < new Date() ? <Badge tone="red">Overdue</Badge> : <Badge tone="amber">Due</Badge>}</td>
                        <td className="td text-right">{f.status === "due" && <PayButton invoiceId={f.id} label="Pay now" />}</td></tr>
                    ))}
                  </tbody>
                </table>
                {due.length > 0 && <p className="mt-2 text-xs text-slate-500">Pay securely by UPI, card or net-banking through Razorpay. Receipts appear here instantly.</p>}
              </Card>
            </div>
          </div>
        );
      })}
    </>
  );
}
