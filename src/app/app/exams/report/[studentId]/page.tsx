import Link from "next/link";
import { notFound } from "next/navigation";
import { requireUser, db, visibleSectionIds } from "@/lib/auth";
import { classAggregate, studentExamHistory } from "@/lib/results";
import { attendanceSummary } from "@/lib/queries";
import { Badge, PageHeader, fmtDate } from "@/components/ui";
import { PrintButton } from "@/components/print-button";
import { LogoMark } from "@/components/logo";

/** Printable report card: staff for their sections, parents for their own children (published results only). */
export default async function ReportCard({ params }: { params: Promise<{ studentId: string }> }) {
  const u = await requireUser("management", "principal", "hod", "teacher", "parent", "student");
  const { studentId } = await params;
  const family = u.role === "parent" || u.role === "student";
  const data = await db(u, async (tx) => {
    const st = await tx.one<{ id: string; name: string; roll_no: string; admission_no: string | null; section_id: string; section: string; branch: string; dob: string | null; guardian: string | null; guardian_id: string | null; institution: string; address: string | null; academic_year: string }>(
      `select u.id, u.name, sp.roll_no, sp.admission_no, sp.section_id, s.grade || ' ' || s.name as section, b.name as branch, sp.date_of_birth as dob,
              g.name as guardian, sp.guardian_id, i.name as institution, i.address, s.academic_year
       from users u join student_profiles sp on sp.user_id = u.id join sections s on s.id = sp.section_id join branches b on b.id = s.branch_id
       join institutions i on i.id = u.institution_id left join users g on g.id = sp.guardian_id where u.id = $1`, [studentId]);
    if (!st) return null;
    const allowed = u.role === "parent" ? st.guardian_id === u.id : u.role === "student" ? st.id === u.id : (await visibleSectionIds(u, tx)).includes(st.section_id);
    if (!allowed) return null;
    const [history, att] = await Promise.all([studentExamHistory(tx, studentId, family), attendanceSummary(tx, studentId)]);
    return { st, history, att };
  });
  if (!data) notFound();
  const { st, history, att } = data;
  // class figures without exposing other students' marks
  const agg = await Promise.all(history.exams.map((h) => family ? classAggregate(u.institutionId, h.exam.id, h.exam.section_id) : Promise.resolve({ avg: h.classAvg, highest: null, n: h.classSize })));
  const subjects = [...new Set(history.exams.flatMap((h) => h.papers.map((p) => p.subject)))];
  return (
    <>
      <PageHeader title="Report card" subtitle={`${st.name} · ${st.section}`} actions={<><Link href={family ? "/app/exams" : "/app/exams"} className="btn-ghost">← Examinations</Link><PrintButton /></>} />
      {history.exams.length === 0 ? <div className="card p-8 text-center text-slate-600">No {family ? "published " : ""}examination results yet.</div> : (
        <div className="card mx-auto max-w-4xl p-6 md:p-10">
          <div className="flex items-center gap-4 border-b-2 border-brand-800 pb-4">
            <LogoMark size={44} />
            <div className="flex-1">
              <div className="font-display text-2xl font-semibold text-brand-800">{st.institution}</div>
              <div className="text-sm text-slate-600">{st.branch}{st.address ? ` · ${st.address}` : ""}</div>
            </div>
            <div className="text-right text-sm"><div className="font-semibold">Progress report</div><div className="text-slate-500">Academic year {st.academic_year}</div></div>
          </div>
          <div className="grid grid-cols-2 gap-x-6 gap-y-1 py-4 text-sm sm:grid-cols-3">
            <div><span className="text-slate-500">Student:</span> <b>{st.name}</b></div>
            <div><span className="text-slate-500">Class:</span> {st.section}</div>
            <div><span className="text-slate-500">Roll no:</span> {st.roll_no}</div>
            <div><span className="text-slate-500">Admission no:</span> {st.admission_no ?? "–"}</div>
            <div><span className="text-slate-500">Date of birth:</span> {st.dob ? fmtDate(st.dob) : "–"}</div>
            <div><span className="text-slate-500">Parent:</span> {st.guardian ?? "–"}</div>
          </div>
          <table className="w-full border border-slate-200 text-sm">
            <thead className="bg-slate-50">
              <tr>
                <th className="border border-slate-200 px-3 py-2 text-left">Subject</th>
                {history.exams.map((h) => <th key={h.exam.id} className="border border-slate-200 px-3 py-2 text-center" colSpan={2}>{h.exam.name}</th>)}
              </tr>
            </thead>
            <tbody>
              {subjects.map((sub) => (
                <tr key={sub}>
                  <td className="border border-slate-200 px-3 py-1.5 font-medium">{sub}</td>
                  {history.exams.map((h) => {
                    const p = h.papers.find((x) => x.subject === sub);
                    const c = p ? h.me.cells[p.id] : null;
                    return [
                      <td key={`${h.exam.id}m`} className={`border border-slate-200 px-3 py-1.5 text-center tabular-nums ${c?.marks != null && p && c.marks < p.pass ? "text-red-700" : ""}`}>{!p ? "" : c?.absent ? "AB" : c?.marks != null ? `${c.marks}/${p.max}` : "–"}</td>,
                      <td key={`${h.exam.id}g`} className="border border-slate-200 px-3 py-1.5 text-center font-semibold">{c?.grade ?? ""}</td>,
                    ];
                  })}
                </tr>
              ))}
              <tr className="bg-brand-50/60 font-semibold">
                <td className="border border-slate-200 px-3 py-2">Total · %</td>
                {history.exams.map((h) => [
                  <td key={`${h.exam.id}t`} className="border border-slate-200 px-3 py-2 text-center tabular-nums">{h.me.total}/{h.me.max} · {h.me.pct ?? "–"}%</td>,
                  <td key={`${h.exam.id}g`} className="border border-slate-200 px-3 py-2 text-center">{h.me.grade}</td>,
                ])}
              </tr>
              <tr className="text-xs text-slate-600">
                <td className="border border-slate-200 px-3 py-1.5">Result{family ? "" : " · rank"}</td>
                {history.exams.map((h, i) => (
                  <td key={h.exam.id} colSpan={2} className="border border-slate-200 px-3 py-1.5 text-center">
                    {h.me.complete ? (h.me.passed ? <Badge tone="green">Pass</Badge> : <Badge tone="red">Needs improvement</Badge>) : "Incomplete"}
                    {!family && h.me.rank ? ` · rank ${h.me.rank} of ${h.classSize}` : ""}
                    {agg[i]?.avg != null && <div className="mt-0.5">Class average {agg[i]!.avg}%{agg[i]!.highest != null ? ` · highest ${agg[i]!.highest}%` : ""}</div>}
                  </td>
                ))}
              </tr>
            </tbody>
          </table>
          <div className="mt-4 grid gap-4 text-sm sm:grid-cols-2">
            <div className="rounded-lg border border-slate-200 p-3"><div className="font-semibold">Attendance (last 30 days)</div>
              <div className="text-slate-600">{att ? `${att.days ? Math.round((100 * (att.present + att.late)) / att.days) : "–"}% · ${att.absent} absent · ${att.late} late` : "–"}</div></div>
            <div className="rounded-lg border border-slate-200 p-3"><div className="font-semibold">Grading</div>
              <div className="text-xs text-slate-600">{history.scale.map((b) => `${b.grade} ≥ ${b.min}%`).join(" · ")}</div></div>
          </div>
          <div className="mt-12 grid grid-cols-3 gap-6 text-center text-xs text-slate-500">
            <div className="border-t border-slate-300 pt-1">Class teacher</div><div className="border-t border-slate-300 pt-1">Principal</div><div className="border-t border-slate-300 pt-1">Parent</div>
          </div>
        </div>
      )}
    </>
  );
}
