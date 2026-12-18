import Link from "next/link";
import { notFound } from "next/navigation";
import { requireUser, db, visibleSectionIds } from "@/lib/auth";
import { attendanceSummary, studentContext, studentMastery } from "@/lib/queries";
import { Badge, Card, MasteryCell, PageHeader, Stat, fmtDate, inr, pct } from "@/components/ui";
import { riskFor } from "@/lib/risk";

export default async function StudentProfile({ params }: { params: Promise<{ id: string }> }) {
  const u = await requireUser("teacher", "hod", "principal", "management");
  const { id } = await params;
  const data = await db(u, async (tx) => {
    const ctx = await studentContext(tx, id);
    if (!ctx || !(await visibleSectionIds(u, tx)).includes(ctx.section_id)) return null;
    const [mastery, att, fees, attempts, tutor, guardian, risk] = await Promise.all([
      studentMastery(tx, id),
      attendanceSummary(tx, id),
      tx.q<{ id: string; title: string; amount: number; due_date: string; status: string }>("select id, title, amount, due_date, status from fee_invoices where student_id = $1 order by due_date", [id]),
      tx.q<{ id: string; title: string; score: number; max_score: number; submitted_at: string; mode: string }>(
        `select t.id, coalesce(a.title, 'Practice: ' || s.name) as title, t.score, t.max_score, t.submitted_at, t.mode
         from attempts t left join assessments a on a.id = t.assessment_id join subjects s on s.id = t.subject_id
         where t.student_id = $1 and t.submitted_at is not null order by t.submitted_at desc limit 10`, [id]),
      tx.q<{ id: string; title: string; flagged: boolean; created_at: string }>("select id, title, flagged, created_at from tutor_sessions where student_id = $1 order by created_at desc limit 5", [id]),
      tx.one<{ name: string; phone: string; preferred_language: string }>("select name, phone, preferred_language from users where id = $1", [ctx.guardian_id]),
      riskFor(tx, [ctx.section_id]).then((r) => r.find((x) => x.student_id === id) ?? null),
    ]);
    return { ctx, mastery, att, fees, attempts, tutor, guardian, risk };
  });
  if (!data) notFound();
  const { ctx, mastery, att, fees, attempts, tutor, guardian, risk } = data;
  const subjects = [...new Set(mastery.map((m) => m.subject))];
  const attPct = att?.days ? Math.round((100 * (att.present + att.late)) / att.days) : null;
  const overdue = fees.filter((f) => f.status === "due" && new Date(f.due_date) < new Date());
  return (
    <>
      <PageHeader title={ctx.name} subtitle={`${ctx.section} · ${ctx.branch} · Roll ${ctx.roll_no}`}
        actions={<Link href={`/app/compliance/hpc/${ctx.id}`} className="btn-secondary">Holistic Progress Card</Link>} />
      <div className="mb-4 grid grid-cols-2 gap-3 lg:grid-cols-5">
        <Stat label="Early-warning risk" value={risk ? `${Math.round(risk.p * 100)}%` : "–"} tone={risk ? ({ high: "bad", medium: "warn", low: "good" } as const)[risk.band] : "default"}
          hint={risk ? (risk.reasons.join(" · ") || "no warning signs") : "needs 2+ scored tests"} />
        <Stat label="Attendance (30d)" value={pct(attPct)} tone={(attPct ?? 100) < 85 ? "bad" : "good"} hint={att?.recent_absent.length ? `Absent: ${att.recent_absent.slice(0, 4).join(", ")}` : "No absences"} />
        <Stat label="Overall mastery" value={pct(mastery.length ? Math.round(mastery.reduce((s, m) => s + m.mastery, 0) / mastery.length) : null)} />
        <Stat label="Fee overdue" value={inr(overdue.reduce((s, f) => s + Number(f.amount), 0))} tone={overdue.length ? "bad" : "good"} />
        <Stat label="Guardian" value={<span className="text-base">{guardian?.name ?? "–"}</span>} hint={guardian ? `${guardian.phone} · prefers ${guardian.preferred_language.toUpperCase()}` : undefined} />
      </div>
      <div className="grid gap-4 lg:grid-cols-3">
        <Card title="Mastery by sub-topic" className="lg:col-span-2">
          {subjects.map((s) => (
            <div key={s} className="mb-4">
              <div className="mb-2 text-sm font-semibold">{s}</div>
              <div className="flex flex-wrap gap-1.5">
                {mastery.filter((m) => m.subject === s).map((m) => (
                  <div key={m.topic_id} className="w-28"><MasteryCell value={m.mastery} title={`${m.chapter} › ${m.topic} (${m.attempts} answers)`} /><div className="mt-0.5 truncate text-[11px] text-slate-600" title={m.topic}>{m.topic}</div></div>
                ))}
              </div>
            </div>
          ))}
        </Card>
        <div className="grid content-start gap-4">
          <Card title="Recent attempts">
            <ul className="grid gap-1.5 text-sm">
              {attempts.map((a) => <li key={a.id} className="flex justify-between gap-2"><span className="truncate">{a.title}</span><span className="tabular-nums">{Number(a.score)}/{Number(a.max_score)}</span></li>)}
              {!attempts.length && <li className="text-slate-500">None yet</li>}
            </ul>
          </Card>
          <Card title="AI tutor sessions">
            <ul className="grid gap-1.5 text-sm">
              {tutor.map((t) => <li key={t.id}><Link className="text-brand-700 hover:underline" href={`/app/tutor-logs/${t.id}`}>{t.title}</Link> {t.flagged && <Badge tone="red">flagged</Badge>} <span className="text-xs text-slate-500">{fmtDate(t.created_at)}</span></li>)}
              {!tutor.length && <li className="text-slate-500">None yet</li>}
            </ul>
          </Card>
        </div>
      </div>
    </>
  );
}
