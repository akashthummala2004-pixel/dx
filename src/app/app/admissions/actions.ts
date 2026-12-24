"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { requireUser, db, audit, normalizePhone, type User } from "@/lib/auth";
import type { Tx } from "@/lib/db";
import { adminBranch, assertBranch, createStudent, friendly, type Credential } from "@/lib/people";
import { ENQUIRY_STATUS, isEnquirySource, isEnquiryStatus } from "@/lib/admissions";

type State = { error?: string; message?: string; credentials?: Credential[] } | null;

const office = () => requireUser("management", "principal");
const str = (f: FormData, k: string) => String(f.get(k) ?? "").trim();
const isDate = (s: string) => /^\d{4}-\d{2}-\d{2}$/.test(s);

/** The enquiry, if it is in this user's scope (principals: their branch, or not yet assigned to one). */
async function scoped(u: User, tx: Tx, id: string) {
  const scope = adminBranch(u);
  return tx.one<{ id: string; status: string; student_name: string; parent_name: string | null; phone: string | null; email: string | null; branch_id: string | null; student_id: string | null }>(
    `select id, status, student_name, parent_name, phone, email, branch_id, student_id from enquiries
     where id = $1 and ($2::uuid is null or branch_id = $2 or branch_id is null)`, [id, scope]);
}

async function log(u: User, tx: Tx, enquiryId: string, body: string) {
  await tx.q("insert into enquiry_activity (institution_id, enquiry_id, author_id, body) values ($1,$2,$3,$4)", [u.institutionId, enquiryId, u.id, body]);
}

export async function addEnquiry(_: State, f: FormData): Promise<State> {
  const u = await office();
  const name = str(f, "student_name");
  const phone = str(f, "phone") ? normalizePhone(str(f, "phone")) : null;
  const email = str(f, "email").toLowerCase() || null;
  const source = str(f, "source");
  const follow = str(f, "next_follow_up");
  if (name.length < 2) return { error: "Enter the student's name." };
  if (!phone && !email) return { error: "Enter a mobile number or email so the office can follow up." };
  if (email && !/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email)) return { error: "That email address doesn't look right." };
  if (!isEnquirySource(source)) return { error: "Choose where the enquiry came from." };
  if (follow && !isDate(follow)) return { error: "Choose a valid follow-up date." };
  try {
    return await db(u, async (tx) => {
      const branchId = adminBranch(u) ?? (str(f, "branch_id") || null);
      await assertBranch(u, tx, branchId);
      const dup = phone ? await tx.one<{ student_name: string }>("select student_name from enquiries where phone = $1 and status not in ('admitted','lost') and lower(student_name) = lower($2)", [phone, name]) : null;
      if (dup) return { error: `${dup.student_name} already has an open enquiry with this number.` };
      const r = await tx.one<{ id: string }>(
        `insert into enquiries (institution_id, branch_id, student_name, grade, parent_name, phone, email, source, next_follow_up, notes, created_by, assigned_to)
         values ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$11) returning id`,
        [u.institutionId, branchId, name, str(f, "grade") || null, str(f, "parent_name") || null, phone, email, source, follow || null, str(f, "notes") || null, u.id]);
      await log(u, tx, r!.id, "Enquiry recorded.");
      await audit(u, tx, "admissions.enquiry.add", { id: r!.id });
      revalidatePath("/app/admissions");
      return { message: `Enquiry for ${name} saved.` };
    });
  } catch (e) {
    return { error: friendly(e) };
  }
}

export async function updateEnquiry(id: string, _: State, f: FormData): Promise<State> {
  const u = await office();
  const status = str(f, "status");
  const follow = str(f, "next_follow_up");
  const lostReason = str(f, "lost_reason") || null;
  if (!isEnquiryStatus(status)) return { error: "Choose a stage." };
  if (status === "admitted") return { error: "Use “Admit student” below to admit, so the student's login is created." };
  if (status === "lost" && !lostReason) return { error: "Say why the enquiry was lost (e.g. joined another school, fees, distance)." };
  if (follow && !isDate(follow)) return { error: "Choose a valid follow-up date." };
  return db(u, async (tx) => {
    const e = await scoped(u, tx, id);
    if (!e) return { error: "Not found." };
    if (e.status === "admitted") return { error: "This enquiry is already admitted." };
    await tx.q(
      `update enquiries set status = $2, next_follow_up = $3, grade = coalesce(nullif($4, ''), grade), lost_reason = $5, updated_at = now() where id = $1`,
      [id, status, status === "lost" ? null : follow || null, str(f, "grade"), status === "lost" ? lostReason : null]);
    const changes: string[] = [];
    if (status !== e.status) changes.push(`Stage: ${ENQUIRY_STATUS[e.status as keyof typeof ENQUIRY_STATUS]?.label ?? e.status} → ${ENQUIRY_STATUS[status].label}${status === "lost" ? ` (${lostReason})` : ""}`);
    if (follow) changes.push(`Next follow-up ${follow}`);
    if (changes.length) await log(u, tx, id, changes.join(". ") + ".");
    revalidatePath(`/app/admissions/${id}`);
    revalidatePath("/app/admissions");
    return { message: "Updated." };
  });
}

export async function addEnquiryNote(id: string, _: State, f: FormData): Promise<State> {
  const u = await office();
  const body = str(f, "body");
  const follow = str(f, "next_follow_up");
  if (body.length < 2) return { error: "Write what happened, e.g. “Called, father will visit on Saturday”." };
  if (follow && !isDate(follow)) return { error: "Choose a valid follow-up date." };
  return db(u, async (tx) => {
    const e = await scoped(u, tx, id);
    if (!e) return { error: "Not found." };
    await log(u, tx, id, body.slice(0, 2000) + (follow ? ` · Next follow-up ${follow}` : ""));
    // the first conversation moves a new enquiry to "contacted"
    await tx.q(
      `update enquiries set updated_at = now(), next_follow_up = case when $2::date is not null then $2::date else next_follow_up end,
              status = case when status = 'new' then 'contacted' else status end where id = $1`, [id, follow || null]);
    revalidatePath(`/app/admissions/${id}`);
    revalidatePath("/app/admissions");
    return { message: "Note added." };
  });
}

export async function admitEnquiry(id: string, _: State, f: FormData): Promise<State> {
  const u = await office();
  let done = false;
  try {
    const r = await db(u, async (tx): Promise<State> => {
      const e = await scoped(u, tx, id);
      if (!e) return { error: "Not found." };
      if (e.status === "admitted") return { error: "Already admitted." };
      const admissionNo = str(f, "admission_no");
      const creds = await createStudent(u, tx, {
        name: str(f, "name") || e.student_name, admission_no: admissionNo, gender: str(f, "gender"), date_of_birth: str(f, "date_of_birth"),
        section_id: str(f, "section_id"), roll_no: str(f, "roll_no"), guardian_name: e.parent_name ?? "",
        guardian_phone: e.phone ?? "", guardian_email: e.email ?? "", guardian_language: str(f, "guardian_language"),
      });
      const s = await tx.one<{ user_id: string; branch_id: string }>(
        "select sp.user_id, s.branch_id from student_profiles sp join sections s on s.id = sp.section_id where sp.admission_no = $1", [admissionNo]);
      await tx.q("update enquiries set status = 'admitted', student_id = $2, branch_id = coalesce(branch_id, $3), next_follow_up = null, updated_at = now() where id = $1", [id, s?.user_id ?? null, s?.branch_id ?? null]);
      await log(u, tx, id, `Admitted · admission no. ${admissionNo}.`);
      await audit(u, tx, "admissions.admit", { id, admissionNo });
      done = true;
      return { message: `${str(f, "name") || e.student_name} is enrolled. Hand over the login details below.`, credentials: creds };
    });
    if (done) { revalidatePath("/app/admissions"); revalidatePath(`/app/admissions/${id}`); }
    return r;
  } catch (e) {
    return { error: friendly(e) };
  }
}

export async function deleteEnquiry(id: string): Promise<State> {
  const u = await office();
  const r = await db(u, async (tx) => {
    const e = await scoped(u, tx, id);
    if (!e) return { error: "Not found." };
    if (e.status === "admitted") return { error: "Admitted enquiries are kept as the admission record." };
    await tx.q("delete from enquiries where id = $1", [id]);
    await audit(u, tx, "admissions.enquiry.delete", { id, name: e.student_name });
    return null;
  });
  if (r) return r;
  revalidatePath("/app/admissions");
  redirect("/app/admissions?deleted=1");
}
