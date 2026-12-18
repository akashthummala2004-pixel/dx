import { type NextRequest } from "next/server";
import { getUser, db, visibleSectionIds, isStaff } from "@/lib/auth";
import { coPoAttainment } from "@/lib/analytics";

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
  } else return new Response("Not found", { status: 404 });
  return new Response("\uFEFF" + body, { headers: { "content-type": "text/csv; charset=utf-8", "content-disposition": `attachment; filename="${name}"` } });
}
