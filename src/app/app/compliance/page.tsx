import Link from "next/link";
import { requireUser, db, visibleSectionIds } from "@/lib/auth";
import { coPoAttainment } from "@/lib/analytics";
import { Badge, Card, Empty, Notice, PageHeader, Tabs } from "@/components/ui";
import { PrintButton } from "@/components/print-button";

export default async function Compliance({ searchParams }: { searchParams: Promise<{ tab?: string; subject?: string; section?: string; target?: string }> }) {
  const u = await requireUser("management", "principal", "hod", "teacher");
  const sp = await searchParams;
  const tabs = u.institutionKind === "college"
    ? [{ key: "copo", label: "CO-PO attainment (NBA/NAAC)", href: "/app/compliance?tab=copo" }, { key: "hpc", label: "Student reports", href: "/app/compliance?tab=hpc" }]
    : [{ key: "hpc", label: "Holistic Progress Cards (NEP 2020)", href: "/app/compliance?tab=hpc" }, { key: "udise", label: "UDISE+ summary", href: "/app/compliance?tab=udise" }];
  const tab = tabs.find((t) => t.key === sp.tab)?.key ?? tabs[0].key;
  return (
    <>
      <PageHeader title="Compliance & accreditation co-pilot" subtitle="Audit evidence generated directly from live academic data: no spreadsheets." actions={<PrintButton />} />
      <Tabs items={tabs} active={tab} />
      {tab === "copo" && <CoPo subject={sp.subject} target={Number(sp.target) || 60} />}
      {tab === "hpc" && <Hpc section={sp.section} />}
      {tab === "udise" && <Udise />}
    </>
  );
}

async function CoPo({ subject, target }: { subject?: string; target: number }) {
  const u = await requireUser();
  const data = await db(u, async (tx) => {
    const subjects = await tx.q<{ id: string; name: string; code: string; grade: string }>(
      "select s.id, s.name, s.code, s.grade from subjects s where exists (select 1 from course_outcomes co where co.subject_id = s.id) order by s.grade, s.name");
    const sid = subjects.find((s) => s.id === subject)?.id ?? subjects[0]?.id;
    if (!sid) return null;
    return { subjects, sid, att: await coPoAttainment(tx, sid, target) };
  });
  if (!data) return <Empty title="No course outcomes defined yet" />;
  const { att } = data;
  const s = data.subjects.find((x) => x.id === data.sid)!;
  return (
    <div className="grid gap-4">
      <div className="no-print flex flex-wrap items-center gap-2">
        {data.subjects.map((x) => <Link key={x.id} href={`/app/compliance?tab=copo&subject=${x.id}&target=${target}`} className={`rounded-full px-3 py-1 text-sm ${x.id === data.sid ? "bg-brand-600 text-white" : "bg-white ring-1 ring-slate-300"}`}>{x.code} · {x.name}</Link>)}
        <span className="ml-auto text-sm text-slate-600">Target:</span>
        {[50, 60, 70].map((t) => <Link key={t} href={`/app/compliance?tab=copo&subject=${data.sid}&target=${t}`} className={`rounded px-2 py-0.5 text-sm ${t === target ? "bg-slate-800 text-white" : "ring-1 ring-slate-300"}`}>{t}%</Link>)}
        <a download href={`/api/export/copo?subject=${data.sid}&target=${target}`} className="btn-secondary !py-1">Export CSV</a>
      </div>
      <Card title={`CO attainment: ${s.code} ${s.name} (${s.grade})`}>
        <table className="w-full">
          <thead><tr><th className="th">CO</th><th className="th">Statement</th><th className="th">Students assessed</th><th className="th">≥ {target}% marks</th><th className="th">% achieving</th><th className="th">Attainment level</th></tr></thead>
          <tbody className="divide-y divide-slate-100">
            {att.cos.map((c) => (
              <tr key={c.id}>
                <td className="td font-semibold">{c.code}</td><td className="td">{c.description}</td>
                <td className="td tabular-nums">{c.students}</td><td className="td tabular-nums">{c.achieved}</td>
                <td className="td tabular-nums">{c.pct}%</td>
                <td className="td"><Badge tone={c.level === 3 ? "green" : c.level === 2 ? "blue" : c.level === 1 ? "amber" : "red"}>Level {c.level}</Badge></td>
              </tr>
            ))}
          </tbody>
        </table>
        <p className="mt-2 text-xs text-slate-500">Level 3: ≥70% of students reach the target · Level 2: ≥60% · Level 1: ≥50% (direct assessment from tagged questions).</p>
      </Card>
      <Card title="CO-PO mapping & PO attainment">
        <div className="overflow-x-auto">
          <table className="w-full text-center">
            <thead><tr><th className="th">CO \ PO</th>{att.pos.map((p) => <th key={p.id} className="th text-center" title={p.description}>{p.code}</th>)}</tr></thead>
            <tbody className="divide-y divide-slate-100">
              {att.cos.map((c) => (
                <tr key={c.id}>
                  <td className="td text-left font-semibold">{c.code}</td>
                  {att.pos.map((p) => { const m = att.map.find((x) => x.co_id === c.id && x.po_id === p.id); return <td key={p.id} className="td tabular-nums">{m ? m.level : "–"}</td>; })}
                </tr>
              ))}
              <tr className="bg-brand-50 font-semibold">
                <td className="td text-left">PO attainment</td>
                {att.pos.map((p) => <td key={p.id} className="td tabular-nums">{p.attainment == null ? "–" : p.attainment.toFixed(2)}</td>)}
              </tr>
            </tbody>
          </table>
        </div>
        <p className="mt-2 text-xs text-slate-500">PO attainment = Σ(mapping strength × CO attainment level) / Σ mapping strength, on a 0–3 scale.</p>
      </Card>
    </div>
  );
}

async function Hpc({ section }: { section?: string }) {
  const u = await requireUser();
  const data = await db(u, async (tx) => {
    const ids = await visibleSectionIds(u, tx);
    const sections = await tx.q<{ id: string; label: string }>(
      "select s.id, s.grade || ' ' || s.name || ' · ' || b.name as label from sections s join branches b on b.id = s.branch_id where s.id = any($1::uuid[]) order by b.name, s.grade, s.name", [ids]);
    const sid = sections.find((s) => s.id === section)?.id ?? sections[0]?.id;
    const students = sid ? await tx.q<{ id: string; name: string; roll_no: string }>(
      "select u.id, u.name, sp.roll_no from student_profiles sp join users u on u.id = sp.user_id where sp.section_id = $1 order by sp.roll_no", [sid]) : [];
    return { sections, sid, students };
  });
  return (
    <div className="grid gap-4">
      <Notice>Each card is built from attendance, sub-topic mastery and assessment data, with AI-drafted teacher remarks you can edit before printing.</Notice>
      <form className="no-print flex items-end gap-2">
        <input type="hidden" name="tab" value="hpc" />
        <div><label className="label">Section</label><select name="section" defaultValue={data.sid} className="input">{data.sections.map((s) => <option key={s.id} value={s.id}>{s.label}</option>)}</select></div>
        <button className="btn-secondary">Load</button>
      </form>
      <Card>
        <div className="grid gap-2 sm:grid-cols-2 lg:grid-cols-3">
          {data.students.map((s) => (
            <Link key={s.id} href={`/app/compliance/hpc/${s.id}`} className="rounded-lg border border-slate-200 px-3 py-2 text-sm hover:border-brand-500">
              <span className="text-slate-500">{s.roll_no}.</span> {s.name}
            </Link>
          ))}
        </div>
      </Card>
    </div>
  );
}

async function Udise() {
  const u = await requireUser();
  const rows = await db(u, async (tx) => {
    const ids = await visibleSectionIds(u, tx);
    return tx.q<{ branch: string; grade: string; boys: number; girls: number; other: number; sections: number; teachers: number }>(
      `select b.name as branch, s.grade,
              count(*) filter (where sp.gender = 'M')::int as boys, count(*) filter (where sp.gender = 'F')::int as girls,
              count(*) filter (where sp.gender not in ('M','F') or sp.gender is null)::int as other,
              count(distinct s.id)::int as sections,
              (select count(*) from users t where t.branch_id = b.id and t.role = 'teacher')::int as teachers
       from student_profiles sp join sections s on s.id = sp.section_id join branches b on b.id = s.branch_id
       where s.id = any($1::uuid[]) group by b.id, b.name, s.grade order by b.name, s.grade`, [ids]);
  });
  const tot = rows.reduce((a, r) => ({ boys: a.boys + r.boys, girls: a.girls + r.girls, other: a.other + r.other, teachers: a.teachers + r.teachers }), { boys: 0, girls: 0, other: 0, teachers: 0 });
  return (
    <Card title="Enrolment & staffing (UDISE+ format)" actions={
    <a download href="/api/export/udise" className="btn-secondary !py-1">Export CSV</a>}>
      <table className="w-full">
        <thead><tr><th className="th">School / branch</th><th className="th">Class</th><th className="th">Sections</th><th className="th">Boys</th><th className="th">Girls</th><th className="th">Other</th><th className="th">Total</th><th className="th">Teachers</th><th className="th">PTR</th></tr></thead>
        <tbody className="divide-y divide-slate-100">
          {rows.map((r) => (
            <tr key={r.branch + r.grade}>
              <td className="td">{r.branch}</td><td className="td">{r.grade}</td><td className="td tabular-nums">{r.sections}</td>
              <td className="td tabular-nums">{r.boys}</td><td className="td tabular-nums">{r.girls}</td><td className="td tabular-nums">{r.other}</td>
              <td className="td font-semibold tabular-nums">{r.boys + r.girls + r.other}</td><td className="td tabular-nums">{r.teachers}</td>
              <td className="td tabular-nums">{r.teachers ? Math.round((r.boys + r.girls + r.other) / r.teachers) : "–"}:1</td>
            </tr>
          ))}
          <tr className="bg-slate-50 font-semibold"><td className="td" colSpan={3}>Total</td><td className="td">{tot.boys}</td><td className="td">{tot.girls}</td><td className="td">{tot.other}</td><td className="td">{tot.boys + tot.girls + tot.other}</td><td className="td">{tot.teachers}</td><td className="td" /></tr>
        </tbody>
      </table>
      <p className="mt-2 text-xs text-slate-500">Figures are live from the student register. Infrastructure and finance sections of UDISE+ are outside this module.</p>
    </Card>
  );
}
