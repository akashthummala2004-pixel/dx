import Link from "next/link";
import { requireUser, db, visibleSectionIds } from "@/lib/auth";
import { kpis, revisionAlerts, type Kpi } from "@/lib/analytics";
import { Card, MasteryCell, Notice, PageHeader, Stat, inr, pct } from "@/components/ui";
import { riskFor } from "@/lib/risk";
import { RiskCard } from "@/components/risk-card";

export default async function Overview({ searchParams }: { searchParams: Promise<{ branch?: string; section?: string }> }) {
  const u = await requireUser("management", "principal", "hod");
  const sp = await searchParams;
  const data = await db(u, async (tx) => {
    const visible = await visibleSectionIds(u, tx);
    let level: "branch" | "section" | "student" = u.role === "management" ? "branch" : "section";
    let scope = visible;
    const crumbs: { label: string; href: string }[] = [];
    if (u.role === "management") crumbs.push({ label: u.institutionName, href: "/app/overview" });
    if (sp.branch) {
      const b = await tx.one<{ id: string; name: string }>("select id, name from branches where id = $1", [sp.branch]);
      if (b) {
        scope = (await tx.q<{ id: string }>("select id from sections where branch_id = $1", [b.id])).map((r) => r.id).filter((id) => visible.includes(id));
        level = "section";
        crumbs.push({ label: b.name, href: `/app/overview?branch=${b.id}` });
      }
    }
    if (sp.section && visible.includes(sp.section)) {
      const s = await tx.one<{ id: string; label: string; branch_id: string; branch: string }>(
        "select s.id, s.grade || ' ' || s.name as label, b.id as branch_id, b.name as branch from sections s join branches b on b.id = s.branch_id where s.id = $1", [sp.section]);
      if (s) {
        if (!sp.branch) crumbs.push({ label: s.branch, href: `/app/overview?branch=${s.branch_id}` });
        crumbs.push({ label: s.label, href: `/app/overview?section=${s.id}` });
        scope = [s.id];
        level = "student";
      }
    }
    const [rows, totals, alerts, branchLabel, risk] = await Promise.all([
      kpis(tx, level, scope),
      kpis(tx, "branch", scope),
      revisionAlerts(tx, scope),
      tx.one<{ kind: string }>("select kind from branches limit 1"),
      riskFor(tx, scope),
    ]);
    return { level, rows, totals, alerts, risk, crumbs, unit: branchLabel?.kind === "department" ? "Department" : "Branch" };
  });

  const t = data.totals.reduce(
    (a, k) => ({
      students: a.students + k.students, active: a.active + k.active, fee: a.fee + k.feeOverdue, feeN: a.feeN + k.feeOverdueCount,
      absentees: a.absentees + k.absentees, acc: a.acc + (k.access ?? 0) * k.students, eng: a.eng + (k.engagement ?? 0) * k.students,
      m: a.m + (k.mastery ?? 0) * k.students, att: a.att + (k.attendance ?? 0) * k.students, syl: a.syl + (k.syllabus ?? 0) * k.students,
    }),
    { students: 0, active: 0, fee: 0, feeN: 0, absentees: 0, m: 0, att: 0, syl: 0, acc: 0, eng: 0 },
  );
  const w = (x: number) => (t.students ? Math.round(x / t.students) : null);
  const head = { branch: data.unit, section: "Section", student: "Student" }[data.level];

  return (
    <>
      <PageHeader
        title={data.level === "branch" ? "Group overview" : data.level === "section" ? `${data.unit} overview` : "Section overview"}
        subtitle={
          <span className="flex flex-wrap items-center gap-1">
            {data.crumbs.map((c, i) => (
              <span key={c.href}>{i > 0 && " › "}<Link className="text-brand-700 hover:underline" href={c.href}>{c.label}</Link></span>
            ))}
            {data.crumbs.length === 0 && <span>Live metrics across your {data.unit.toLowerCase()}</span>}
          </span>
        }
        actions={<Link href="/app/heatmap" className="btn-secondary">Open gap heatmap</Link>}
      />
      {t.students === 0 && <div className="mb-4"><Notice tone="blue">No students yet. Finish setting up under <Link className="font-semibold underline" href="/app/admin">Administration</Link>: structure, subjects &amp; syllabus, staff, then students.</Notice></div>}
      <div className="mb-6 grid grid-cols-2 gap-3 lg:grid-cols-6">
        <Stat label="Students" value={t.students.toLocaleString("en-IN")} />
        <Stat label="Daily access (14d)" value={pct(w(t.acc))} hint={<span title="LearnPlatform method: share of students with at least one learning event on an average school day">{`${t.active} active in 21 days · index ${(w(t.eng) ?? 0).toLocaleString("en-IN")}`}</span>} tone={(w(t.acc) ?? 100) < 30 ? "warn" : "good"} />
        <Stat label="Avg mastery" value={pct(w(t.m))} tone={(w(t.m) ?? 100) < 60 ? "warn" : "good"} />
        <Stat label="Syllabus covered" value={pct(w(t.syl))} />
        <Stat label="Attendance (30d)" value={pct(w(t.att))} hint={`${t.absentees} with 4+ absences`} tone={t.absentees > 0 ? "warn" : "good"} />
        <Stat label="Fee overdue" value={inr(t.fee)} hint={`${t.feeN} students at risk`} tone={t.fee > 0 ? "bad" : "good"} />
      </div>

      <div className="grid gap-4 2xl:grid-cols-3">
        <Card title={`By ${head.toLowerCase()}`} className="2xl:col-span-2">
          <div className="overflow-x-auto">
            <table className="w-full">
              <thead>
                <tr><th className="th">{head}</th><th className="th">Students</th><th className="th" title="Share of students active on an average school day (last 14 days)">Daily access</th><th className="th" title="Learning events per 1,000 students per school day (LearnPlatform engagement index)">Engagement</th><th className="th">Mastery</th><th className="th">Syllabus</th><th className="th">Attendance</th><th className="th">Fee overdue</th></tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {data.rows.map((k) => <KpiRow key={k.id} k={k} level={data.level} />)}
              </tbody>
            </table>
          </div>
          <p className="mt-3 text-xs text-slate-500">Click a row to drill down: {data.unit} → Section → Student. Rows highlighted amber need attention (mastery &lt; 60%, attendance &lt; 90% or syllabus behind). Engagement follows the LearnPlatform method: learning events (answers and tutor messages) per 1,000 students per school day.</p>
        </Card>
        <div className="grid content-start gap-4 lg:grid-cols-2 2xl:grid-cols-1">
        <RiskCard rows={data.risk} limit={10} />
        <Card title="Weakest sub-topics in scope">
          <ul className="grid gap-2">
            {data.alerts.slice(0, 10).map((a) => (
              <li key={a.section_id + a.topic_id} className="flex items-center gap-2">
                <div className="w-12"><MasteryCell value={a.mastery} /></div>
                <div className="min-w-0 text-sm">
                  <div className="truncate font-medium">{a.topic}</div>
                  <div className="truncate text-xs text-slate-500">{a.subject} · {a.section} · {a.branch}</div>
                </div>
              </li>
            ))}
            {data.alerts.length === 0 && <li className="text-sm text-slate-500">No sub-topic is below the alert threshold.</li>}
          </ul>
        </Card>
        </div>
      </div>
    </>
  );
}

function KpiRow({ k, level }: { k: Kpi; level: "branch" | "section" | "student" }) {
  const href = level === "branch" ? `/app/overview?branch=${k.id}` : level === "section" ? `/app/overview?section=${k.id}` : `/app/students/${k.id}`;
  const warn = (k.mastery ?? 100) < 60 || (k.attendance ?? 100) < 90 || (level !== "student" && (k.syllabus ?? 100) < 70);
  return (
    <tr className={`cursor-pointer hover:bg-slate-50 ${warn ? "bg-amber-50/60" : ""}`}>
      <td className="td"><Link href={href} className="font-medium text-brand-700 hover:underline">{k.label}</Link>{k.sub && <div className="text-xs text-slate-500">{k.sub}</div>}</td>
      <td className="td tabular-nums">{k.students}</td>
      <td className="td tabular-nums">{pct(k.access)}</td>
      <td className="td tabular-nums">{(k.engagement ?? 0).toLocaleString("en-IN")}</td>
      <td className="td w-20"><MasteryCell value={k.mastery} /></td>
      <td className="td tabular-nums">{pct(k.syllabus)}</td>
      <td className={`td tabular-nums ${(k.attendance ?? 100) < 90 ? "font-semibold text-red-700" : ""}`}>{pct(k.attendance)}{k.absentees > 0 && level !== "student" && <span className="ml-1 text-xs text-slate-500">({k.absentees} chronic)</span>}</td>
      <td className={`td tabular-nums ${k.feeOverdue ? "text-red-700" : "text-slate-400"}`}>{k.feeOverdue ? `${inr(k.feeOverdue)} (${k.feeOverdueCount})` : "–"}</td>
    </tr>
  );
}
