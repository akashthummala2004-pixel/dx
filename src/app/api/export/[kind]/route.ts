import { type NextRequest } from "next/server";
import { getUser, db, visibleSectionIds, isStaff } from "@/lib/auth";
import { coPoAttainment } from "@/lib/analytics";
import { isKind, pctOf, sectionReport } from "@/lib/checkin";

const csv = (rows: (string | number | null)[][]) =>
  rows.map((r) => r.map((v) => (v == null ? "" : /[",\n]/.test(String(v)) ? `"${String(v).replace(/"/g, '""')}"` : String(v))).join(",")).join("\n");

export async function GET(req: NextRequest, { params }: { params: Promise<{ kind: string }> }) {
  const u = await getUser();
  if (!u || !isStaff(u.role)) return new Response("Unauthorized", { status: 401 });
  const { kind } = await params;
  let body = "";
  let name = "export.csv";
  if (kind === "copo") {
    const subject = req.nextUrl.searchParams.get("subject") ?? "";
    const target = Number(req.nextUrl.searchParams.get("target")) || 60;
    const att = await db(u, (tx) => coPoAttainment(tx, subject, target));
    body = csv([
      ["CO", "Statement", "Students", `Achieved >= ${target}%`, "% achieving", "Level"],
      ...att.cos.map((c) => [c.code, c.description, c.students, c.achieved, c.pct, c.level]),
      [],
      ["PO", "Description", "Attainment (0-3)"],
      ...att.pos.map((p) => [p.code, p.description, p.attainment]),
    ]);
    name = "co-po-attainment.csv";
  } else if (kind === "udise") {
    const rows = await db(u, async (tx) => {
      const ids = await visibleSectionIds(u, tx);
      return tx.q<{ branch: string; grade: string; boys: number; girls: number; other: number }>(
        `select b.name as branch, s.grade, count(*) filter (where sp.gender = 'M')::int as boys, count(*) filter (where sp.gender = 'F')::int as girls,
                count(*) filter (where sp.gender not in ('M','F') or sp.gender is null)::int as other
         from student_profiles sp join sections s on s.id = sp.section_id join branches b on b.id = s.branch_id
         where s.id = any($1::uuid[]) group by b.name, s.grade order by b.name, s.grade`, [ids]);
    });
    body = csv([["Branch", "Class", "Boys", "Girls", "Other", "Total"], ...rows.map((r) => [r.branch, r.grade, r.boys, r.girls, r.other, r.boys + r.girls + r.other])]);
    name = "udise-enrolment.csv";
  } else if (kind === "checkin") {
    const section = req.nextUrl.searchParams.get("section") ?? "";
    const k = req.nextUrl.searchParams.get("kind");
    const out = await db(u, async (tx) => {
      if (!(await visibleSectionIds(u, tx)).includes(section)) return null;
      const label = await tx.one<{ l: string }>("select grade || ' ' || name as l from sections where id = $1", [section]);
      return { label: label!.l, r: await sectionReport(tx, section, isKind(k) ? k : undefined) };
    });
    if (!out) return new Response("Not found", { status: 404 });
    const { r } = out;
    body = csv([
      ["Roll", "Student", ...r.subjects.flatMap((s) => [`${s.name} attended`, `${s.name} held`, `${s.name} %`]), "Total attended", "Total held", "Overall %"],
      ...r.students.map((st) => [st.roll_no, st.name, ...r.subjects.flatMap((s) => [st.cells[s.id] ?? 0, s.held, pctOf(st.cells[s.id] ?? 0, s.held)]), st.attended, r.held, pctOf(st.attended, r.held)]),
    ]);
    name = `class-attendance-${out.label.replace(/[^\w]+/g, "-").toLowerCase()}${isKind(k) ? `-${k}` : ""}.csv`;
  } else if (kind === "attendance") {
    const section = req.nextUrl.searchParams.get("section") ?? "";
    const month = req.nextUrl.searchParams.get("month") ?? "";
    if (!/^\d{4}-\d{2}$/.test(month)) return new Response("Bad month", { status: 400 });
    const [y, m] = month.split("-").map(Number);
    const days = new Date(y, m, 0).getDate();
    const out = await db(u, async (tx) => {
      if (!(await visibleSectionIds(u, tx)).includes(section)) return null;
      const label = await tx.one<{ label: string }>("select s.grade || ' ' || s.name as label from sections s where s.id = $1", [section]);
      const students = await tx.q<{ id: string; name: string; roll_no: string }>(
        "select u.id, u.name, sp.roll_no from student_profiles sp join users u on u.id = sp.user_id where sp.section_id = $1 and u.active order by sp.roll_no", [section]);
      const marks = await tx.q<{ student_id: string; d: number; status: string }>(
        "select student_id, extract(day from date)::int as d, status from attendance where section_id = $1 and date >= $2::date and date < ($2::date + interval '1 month')", [section, `${month}-01`]);
      return { label: label?.label ?? "section", students, marks };
    });
    if (!out) return new Response("Not found", { status: 404 });
    const g = new Map(out.marks.map((x) => [`${x.student_id}|${x.d}`, x.status === "present" ? "P" : x.status === "absent" ? "A" : "L"]));
    const dayCols = Array.from({ length: days }, (_, i) => i + 1);
    body = csv([
      ["Roll", "Student", ...dayCols.map(String), "Present", "Late", "Absent", "%"],
      ...out.students.map((s) => {
        const row = dayCols.map((d) => g.get(`${s.id}|${d}`) ?? "");
        const p = row.filter((x) => x === "P").length, l = row.filter((x) => x === "L").length, a = row.filter((x) => x === "A").length;
        return [s.roll_no, s.name, ...row, p, l, a, p + l + a ? Math.round((100 * (p + l)) / (p + l + a)) : ""];
      }),
    ]);
    name = `attendance-${out.label.replace(/[^\w-]+/g, "-")}-${month}.csv`;
  } else return new Response("Not found", { status: 404 });
  return new Response("\uFEFF" + body, { headers: { "content-type": "text/csv; charset=utf-8", "content-disposition": `attachment; filename="${name}"` } });
}
