import Link from "next/link";
import { requireUser, db } from "@/lib/auth";
import { adminBranch } from "@/lib/people";
import { Notice, PageHeader } from "@/components/ui";
import { AdminTabs } from "./tabs";

export default async function AdminHome({ searchParams }: { searchParams: Promise<{ welcome?: string }> }) {
  const u = await requireUser("management", "principal", "hod");
  const { welcome } = await searchParams;
  const b = adminBranch(u);
  const c = await db(u, (tx) =>
    tx.one<{ branches: number; sections: number; subjects: number; topics: number; staff: number; assignments: number; students: number; parents: number; pos: number }>(
      `select (select count(*) from branches where $1::uuid is null or id = $1)::int as branches,
              (select count(*) from sections where $1::uuid is null or branch_id = $1)::int as sections,
              (select count(*) from subjects)::int as subjects,
              (select count(*) from topics where parent_id is not null)::int as topics,
              (select count(*) from users where role in ('teacher','hod','principal') and active and ($1::uuid is null or branch_id = $1))::int as staff,
              (select count(*) from teacher_assignments ta join sections s on s.id = ta.section_id where $1::uuid is null or s.branch_id = $1)::int as assignments,
              (select count(*) from student_profiles sp join sections s on s.id = sp.section_id where $1::uuid is null or s.branch_id = $1)::int as students,
              (select count(*) from users where role = 'parent' and ($1::uuid is null or branch_id = $1))::int as parents,
              (select count(*) from program_outcomes)::int as pos`,
      [b],
    ),
  );
  const college = u.institutionKind === "college";
  const steps: { done: boolean; title: string; hint: string; href: string; count: string }[] = [
    { done: c!.branches > 0, title: college ? "Add departments" : "Add branches / campuses", hint: college ? "e.g. CSE, ECE, Mechanical" : "One per campus. Single-campus schools already have “Main campus”.", href: "/app/admin/structure", count: `${c!.branches}` },
    { done: c!.sections > 0, title: "Create classes & sections", hint: college ? "e.g. B.Tech CSE · Sem 3, section A" : "e.g. Class 8, section A", href: "/app/admin/structure", count: `${c!.sections}` },
    { done: c!.subjects > 0, title: "Add subjects", hint: "Per class/programme, with a code", href: "/app/admin/subjects", count: `${c!.subjects}` },
    { done: c!.topics > 0, title: "Load the syllabus", hint: "Paste the table of contents; chapters & sub-topics are created for you. The heatmaps and tagging run on these.", href: "/app/admin/subjects", count: `${c!.topics} sub-topics` },
    ...(college ? [{ done: c!.pos > 0, title: "Define program outcomes (POs) and course outcomes (COs)", hint: "Needed for CO-PO attainment reports", href: "/app/admin/outcomes", count: `${c!.pos} POs` }] : []),
    { done: c!.staff > 0, title: "Add staff", hint: "One by one or CSV import. Each gets a temporary password or an email invite.", href: "/app/admin/staff", count: `${c!.staff}` },
    { done: c!.assignments > 0, title: "Assign teachers to sections & subjects", hint: "Controls what each teacher sees and teaches", href: "/app/admin/assignments", count: `${c!.assignments}` },
    { done: c!.students > 0, title: "Enrol students & parents", hint: "CSV import creates student and parent logins and prints login slips", href: "/app/admin/students", count: `${c!.students} students · ${c!.parents} parents` },
  ];
  const done = steps.filter((s) => s.done).length;
  return (
    <>
      <PageHeader title="Administration" subtitle={`${u.institutionName}${b ? " · your branch" : ""}`} />
      <AdminTabs u={u} active="setup" />
      {welcome && <div className="mb-4"><Notice tone="green">Your workspace is ready. Work through the steps below. Teachers can start uploading material as soon as subjects, syllabus and assignments exist.</Notice></div>}
      <div className="mb-3 text-sm text-slate-600">{done} of {steps.length} setup steps complete</div>
      <div className="mb-4 h-2 overflow-hidden rounded-full bg-slate-200"><div className="h-full bg-emerald-500" style={{ width: `${(100 * done) / steps.length}%` }} /></div>
      <ol className="grid gap-2">
        {steps.map((s, i) => (
          <li key={s.title}>
            <Link href={s.href} className="card flex items-center gap-4 p-4 hover:border-brand-500">
              <span className={`grid h-8 w-8 shrink-0 place-items-center rounded-full text-sm font-bold ${s.done ? "bg-emerald-500 text-white" : "bg-slate-200 text-slate-600"}`}>{s.done ? "✓" : i + 1}</span>
              <span className="flex-1"><span className="font-semibold">{s.title}</span><span className="block text-sm text-slate-600">{s.hint}</span></span>
              <span className="text-sm tabular-nums text-slate-500">{s.count}</span>
            </Link>
          </li>
        ))}
      </ol>
    </>
  );
}
