import Link from "next/link";
import { requireUser, db, visibleSectionIds } from "@/lib/auth";
import { gradingScale, parentChildren, todayIST } from "@/lib/school";
import { Badge, Card, Empty, PageHeader, fmtDate } from "@/components/ui";
import { ActionForm, Submit } from "@/components/form-bits";
import { ChildSwitcher } from "@/components/child-switcher";
import { createExam, saveGrading } from "./actions";

export default async function Exams({ searchParams }: { searchParams: Promise<{ child?: string }> }) {
  const u = await requireUser("management", "principal", "hod", "teacher", "parent", "student");
  const sp = await searchParams;
  if (u.role === "parent" || u.role === "student") return <FamilyView child={sp.child} />;
  if (u.role === "teacher") return <TeacherView />;
  return <AdminView />;
}

async function AdminView() {
  const u = await requireUser("management", "principal", "hod");
  const data = await db(u, async (tx) => {
    const ids = await visibleSectionIds(u, tx);
    const exams = await tx.q<{ id: string; name: string; academic_year: string; start_date: string | null; end_date: string | null; status: string; papers: number; submitted: number; sections: number }>(
      `select e.id, e.name, e.academic_year, e.start_date, e.end_date, e.status,
              count(p.id)::int as papers, count(p.submitted_at)::int as submitted, count(distinct p.section_id)::int as sections
       from exams e join exam_papers p on p.exam_id = e.id where p.section_id = any($1::uuid[])
       group by e.id order by e.start_date desc nulls first, e.created_at desc`, [ids]);
    const sections = await tx.q<{ id: string; label: string; grade: string }>(
      "select s.id, s.grade, s.grade || ' ' || s.name || ' · ' || b.name as label from sections s join branches b on b.id = s.branch_id where s.id = any($1::uuid[]) order by b.name, s.grade, s.name", [ids]);
    return { exams, sections, scale: await gradingScale(tx) };
  });
  const admin = u.role === "management" || u.role === "principal";
  return (
    <>
      <PageHeader title="Examinations" subtitle="Term and annual examinations: schedule, marks entry by subject teachers, results and report cards." />
      <div className="grid gap-4 xl:grid-cols-3">
        <Card title="Examinations" className="xl:col-span-2">
          {data.exams.length === 0 ? <Empty title="No examinations yet." /> : (
            <table className="w-full">
              <thead><tr><th className="th">Examination</th><th className="th">Dates</th><th className="th">Marks submitted</th><th className="th">Results</th></tr></thead>
              <tbody className="divide-y divide-slate-100">
                {data.exams.map((e) => (
                  <tr key={e.id}>
                    <td className="td"><Link href={`/app/exams/${e.id}`} className="font-medium text-brand-700 hover:underline">{e.name}</Link><div className="text-xs text-slate-500">{e.academic_year} · {e.sections} sections</div></td>
                    <td className="td text-sm">{e.start_date ? `${fmtDate(e.start_date)} – ${fmtDate(e.end_date)}` : "–"}</td>
                    <td className="td tabular-nums">{e.submitted}/{e.papers}</td>
                    <td className="td">{e.status === "published" ? <Badge tone="green">Published</Badge> : <Badge>Not published</Badge>}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </Card>
        <div className="grid content-start gap-4">
          {admin && (
            <Card title="New examination">
              <ActionForm action={createExam} className="grid gap-2">
                <input name="name" required className="input" placeholder="e.g. Term 1 examination" />
                <div className="grid grid-cols-2 gap-2">
                  <div><label className="label">From</label><input name="start_date" type="date" className="input" /></div>
                  <div><label className="label">To</label><input name="end_date" type="date" className="input" /></div>
                  <div><label className="label">Max marks / paper</label><input name="max_marks" type="number" min={1} defaultValue={80} className="input" /></div>
                  <div><label className="label">Pass mark %</label><input name="pass_pct" type="number" min={0} max={100} defaultValue={33} className="input" /></div>
                </div>
                <input type="hidden" name="academic_year" value="2026-27" />
                <div className="label">Classes</div>
                <div className="max-h-44 overflow-y-auto rounded-lg border border-slate-200 p-2 text-sm">
                  {data.sections.map((s) => <label key={s.id} className="flex items-center gap-2 py-0.5"><input type="checkbox" name="sections" value={s.id} /> {s.label}</label>)}
                </div>
                <Submit pending="Creating…">Create examination</Submit>
                <p className="text-xs text-slate-500">A paper is created for every subject taught in each class. Set dates and maximum marks per paper on the next screen.</p>
              </ActionForm>
            </Card>
          )}
          <Card title="Grading scale">
            {u.role === "management" ? (
              <ActionForm action={saveGrading} className="grid gap-2">
                <textarea name="scale" rows={8} className="input font-mono text-sm" defaultValue={data.scale.map((b) => `${b.grade} ${b.min}${b.point != null ? ` ${b.point}` : ""}`).join("\n")} />
                <p className="text-xs text-slate-500">One band per line: grade, minimum %, grade point (optional). Default is the CBSE 8-point scale.</p>
                <Submit className="btn-secondary">Save scale</Submit>
              </ActionForm>
            ) : <p className="text-sm text-slate-600">{data.scale.map((b) => `${b.grade} ≥ ${b.min}%`).join(" · ")}</p>}
          </Card>
        </div>
      </div>
    </>
  );
}

async function TeacherView() {
  const u = await requireUser("teacher");
  const papers = await db(u, (tx) => tx.q<{ id: string; exam_id: string; exam: string; section: string; subject: string; exam_date: string | null; max_marks: number; submitted_at: string | null; status: string; entered: number; students: number }>(
    `select p.id, e.id as exam_id, e.name as exam, s.grade || ' ' || s.name as section, sub.name as subject, p.exam_date, p.max_marks, p.submitted_at, e.status,
            (select count(*) from exam_marks m where m.paper_id = p.id and (m.marks is not null or m.absent))::int as entered,
            (select count(*) from student_profiles sp join users su on su.id = sp.user_id where sp.section_id = p.section_id and su.active)::int as students
     from exam_papers p join exams e on e.id = p.exam_id join sections s on s.id = p.section_id join subjects sub on sub.id = p.subject_id
     join teacher_assignments ta on ta.section_id = p.section_id and ta.subject_id = p.subject_id and ta.teacher_id = $1
     order by p.submitted_at nulls first, p.exam_date nulls last, e.created_at desc`, [u.id]));
  return (
    <>
      <PageHeader title="Examinations" subtitle="Enter marks for your papers. Submitting locks the sheet; the principal publishes results to parents." />
      <Card>
        {papers.length === 0 ? <Empty title="No examination papers for your classes yet." /> : (
          <div className="overflow-x-auto"><table className="w-full">
            <thead><tr><th className="th">Examination</th><th className="th">Class · Subject</th><th className="th">Date</th><th className="th">Entered</th><th className="th" /></tr></thead>
            <tbody className="divide-y divide-slate-100">
              {papers.map((p) => (
                <tr key={p.id}>
                  <td className="td">{p.exam} {p.status === "published" && <Badge tone="green">results out</Badge>}</td>
                  <td className="td">{p.section} · {p.subject} <span className="text-xs text-slate-500">/{Number(p.max_marks)}</span></td>
                  <td className="td text-sm">{fmtDate(p.exam_date)}</td>
                  <td className="td tabular-nums">{p.entered}/{p.students}</td>
                  <td className="td text-right"><Link href={`/app/exams/${p.exam_id}/paper/${p.id}`} className={p.submitted_at ? "text-sm text-brand-700 hover:underline" : "btn-primary !py-1"}>{p.submitted_at ? "View (submitted)" : "Enter marks"}</Link></td>
                </tr>
              ))}
            </tbody>
          </table></div>
        )}
      </Card>
    </>
  );
}

async function FamilyView({ child }: { child?: string }) {
  const u = await requireUser("parent", "student");
  const data = await db(u, async (tx) => {
    const fam = u.role === "parent" ? await parentChildren(u, tx, child) : { kids: [], child: await tx.one<{ id: string; name: string; section_id: string; section: string }>(
      "select u.id, u.name, sp.section_id, s.grade || ' ' || s.name as section from users u join student_profiles sp on sp.user_id = u.id join sections s on s.id = sp.section_id where u.id = $1", [u.id]) };
    if (!fam.child) return null;
    const schedule = await tx.q<{ exam: string; subject: string; exam_date: string; start_time: string | null; max_marks: number }>(
      `select e.name as exam, sub.name as subject, to_char(p.exam_date, 'YYYY-MM-DD') as exam_date, to_char(p.start_time, 'HH24:MI') as start_time, p.max_marks
       from exam_papers p join exams e on e.id = p.exam_id join subjects sub on sub.id = p.subject_id
       where p.section_id = $1 and p.exam_date >= $2::date order by p.exam_date, p.start_time`, [fam.child.section_id, todayIST()]);
    const results = await tx.q<{ id: string; name: string; published_at: string }>(
      `select distinct e.id, e.name, e.published_at from exams e join exam_papers p on p.exam_id = e.id
       where p.section_id = $1 and e.status = 'published' order by e.published_at desc`, [fam.child.section_id]);
    return { ...fam, schedule, results };
  });
  if (!data) return <Empty title="No student linked to your account yet." />;
  return (
    <>
      <PageHeader title="Examinations" subtitle={`${data.child!.name} · ${data.child!.section}`}
        actions={data.results.length > 0 ? <Link href={`/app/exams/report/${data.child!.id}`} className="btn-primary">Report card</Link> : undefined} />
      <ChildSwitcher kids={data.kids} active={data.child!.id} path="/app/exams" />
      <div className="grid gap-4 lg:grid-cols-2">
        <Card title="Upcoming papers">
          {data.schedule.length === 0 ? <p className="text-sm text-slate-600">No upcoming examination papers.</p> : (
            <table className="w-full"><tbody className="divide-y divide-slate-100">
              {data.schedule.map((p, i) => (
                <tr key={i}><td className="td whitespace-nowrap font-medium">{new Date(p.exam_date).toLocaleDateString("en-IN", { weekday: "short", day: "numeric", month: "short" })}{p.start_time ? ` · ${p.start_time}` : ""}</td>
                  <td className="td">{p.subject}</td><td className="td text-sm text-slate-500">{p.exam} · {Number(p.max_marks)} marks</td></tr>
              ))}
            </tbody></table>
          )}
        </Card>
        <Card title="Results">
          {data.results.length === 0 ? <p className="text-sm text-slate-600">No results published yet.</p> : (
            <ul className="divide-y divide-slate-100">
              {data.results.map((r) => (
                <li key={r.id} className="flex items-center justify-between py-2"><span className="font-medium">{r.name}</span>
                  <span className="text-sm text-slate-500">published {fmtDate(r.published_at)}</span></li>
              ))}
            </ul>
          )}
          {data.results.length > 0 && <Link href={`/app/exams/report/${data.child!.id}`} className="mt-3 inline-block text-sm font-medium text-brand-700 hover:underline">Open report card →</Link>}
        </Card>
      </div>
    </>
  );
}
