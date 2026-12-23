"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { requireUser, db, visibleSectionIds, audit, type User } from "@/lib/auth";
import type { Tx } from "@/lib/db";

type State = { error?: string; message?: string } | null;
const MAX_ROWS = 12; // keep in step with ROWS in page.tsx

function parse(f: FormData) {
  const name = String(f.get("name") ?? "").trim();
  const grade = String(f.get("grade") ?? "").trim() || null;
  const year = String(f.get("academic_year") ?? "").trim() || "2026-27";
  const items: { head: string; amount: number; due: string }[] = [];
  for (let i = 0; i < MAX_ROWS; i++) {
    const head = String(f.get(`head_${i}`) ?? "").trim();
    const raw = String(f.get(`amount_${i}`) ?? "").trim();
    const due = String(f.get(`due_${i}`) ?? "");
    if (!raw) continue; // rows without an amount are ignored (the starter rows have heads pre-filled)
    const amount = Number(raw);
    if (!head || !(amount > 0) || !/^\d{4}-\d{2}-\d{2}$/.test(due)) return { error: `Row ${i + 1}: give a fee head, an amount above 0 and a due date (or clear the row).` } as const;
    items.push({ head, amount, due });
  }
  if (!name) return { error: "Name the structure, e.g. “Class 8 · 2026-27”." } as const;
  if (!items.length) return { error: "Add at least one fee head with an amount and due date." } as const;
  return { name, grade, year, items } as const;
}

async function writeItems(u: User, tx: Tx, id: string, items: { head: string; amount: number; due: string }[]) {
  await tx.q("delete from fee_structure_items where structure_id = $1", [id]);
  for (const [i, it] of items.entries())
    await tx.q("insert into fee_structure_items (institution_id, structure_id, head, amount, due_date, position) values ($1,$2,$3,$4,$5,$6)",
      [u.institutionId, id, it.head, it.amount, it.due, i]);
}

async function editable(u: User, tx: Tx, id: string) {
  const s = await tx.one<{ branch_id: string | null }>("select branch_id from fee_structures where id = $1", [id]);
  if (!s) return false;
  return u.role === "management" || s.branch_id === u.branchId;
}

export async function saveStructure(id: string | null, _: State, f: FormData): Promise<State> {
  const u = await requireUser("management", "principal");
  const p = parse(f);
  if ("error" in p) return { error: p.error };
  const branch = u.role === "principal" ? u.branchId : String(f.get("branch_id") ?? "") || null;
  const newId = await db(u, async (tx) => {
    let sid = id;
    if (sid) {
      if (!(await editable(u, tx, sid))) return null;
      await tx.q("update fee_structures set name = $2, grade = $3, academic_year = $4, branch_id = $5 where id = $1", [sid, p.name, p.grade, p.year, branch]);
    } else {
      sid = (await tx.one<{ id: string }>("insert into fee_structures (institution_id, branch_id, name, grade, academic_year, created_by) values ($1,$2,$3,$4,$5,$6) returning id",
        [u.institutionId, branch, p.name, p.grade, p.year, u.id]))!.id;
    }
    await writeItems(u, tx, sid, p.items);
    await audit(u, tx, id ? "fee_structure.update" : "fee_structure.create", { id: sid, name: p.name, total: p.items.reduce((s, i) => s + i.amount, 0) });
    return sid;
  });
  if (!newId) return { error: "You can only edit structures for your own branch." };
  revalidatePath("/app/fee-structures");
  if (!id) redirect(`/app/fee-structures?id=${newId}`);
  return { message: "Saved. Invoices already raised are not changed; apply again to bill students who were missed." };
}

export async function deleteStructure(id: string) {
  const u = await requireUser("management", "principal");
  await db(u, async (tx) => {
    if (!(await editable(u, tx, id))) throw new Error("You can only delete structures for your own branch.");
    await tx.q("delete from fee_structures where id = $1", [id]);
    await audit(u, tx, "fee_structure.delete", { id });
  });
  redirect("/app/fee-structures");
}

/** Raise one invoice per fee head for every active student in the chosen sections. */
export async function applyStructure(id: string, _: State, f: FormData): Promise<State> {
  const u = await requireUser("management", "principal");
  const sections = f.getAll("sections").map(String);
  if (!sections.length) return { error: "Choose at least one section." };
  return db(u, async (tx) => {
    const allowed = new Set(await visibleSectionIds(u, tx));
    const chosen = sections.filter((s) => allowed.has(s));
    const items = await tx.q<{ head: string; amount: number; due_date: string }>("select head, amount, to_char(due_date, 'YYYY-MM-DD') as due_date from fee_structure_items where structure_id = $1 order by position", [id]);
    if (!items.length) return { error: "This structure has no fee heads." };
    let raised = 0;
    for (const it of items) {
      const r = await tx.q<{ id: string }>(
        `insert into fee_invoices (institution_id, student_id, title, amount, due_date, structure_id)
         select $1, sp.user_id, $2, $3, $4::date, $5 from student_profiles sp join users su on su.id = sp.user_id
         where sp.section_id = any($6::uuid[]) and su.active
           and not exists (select 1 from fee_invoices x where x.student_id = sp.user_id and x.title = $2 and x.due_date = $4::date)
         returning id`, [u.institutionId, it.head, it.amount, it.due_date, id, chosen]);
      raised += r.length;
    }
    const students = (await tx.one<{ n: number }>("select count(*)::int as n from student_profiles sp join users su on su.id = sp.user_id where sp.section_id = any($1::uuid[]) and su.active", [chosen]))!.n;
    await audit(u, tx, "fee_structure.apply", { id, sections: chosen.length, raised });
    revalidatePath("/app/fee-structures");
    revalidatePath("/app/fees");
    return { message: `${raised} invoices raised for ${students} students (${items.length} fee heads each). Anything already billed was skipped.` };
  });
}
