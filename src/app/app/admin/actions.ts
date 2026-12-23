"use server";

import { revalidatePath } from "next/cache";
import { requireUser, db, audit, createToken, tempPassword, hashPassword, appUrl, normalizePhone, type User, type Role } from "@/lib/auth";
import type { Tx } from "@/lib/db";
import { adminBranch, assertBranch, createPerson, friendly, institutionCode, type Credential } from "@/lib/people";
import { parseCsv } from "@/lib/csv";
import { chatJson } from "@/lib/ai";
import { sendEmail } from "@/lib/mail";
import { encrypt } from "@/lib/secrets";

export type AdminState = { error?: string; message?: string; credentials?: Credential[] } | null;

const admin = () => requireUser("management", "principal", "hod");
const str = (f: FormData, k: string) => String(f.get(k) ?? "").trim();
const opt = (f: FormData, k: string) => str(f, k) || null;

/** Run an admin mutation in the user's tenant, turning errors into form messages. */
async function run(u: User, path: string, fn: (tx: Tx) => Promise<AdminState | void>): Promise<AdminState> {
  try {
    const r = await db(u, fn);
    revalidatePath(path);
    return r ?? { message: "Saved." };
  } catch (e) {
    return { error: friendly(e) };
  }
}

// ───────────── structure ─────────────

export async function saveBranch(_: AdminState, f: FormData): Promise<AdminState> {
  const u = await requireUser("management");
  return run(u, "/app/admin/structure", async (tx) => {
    const name = str(f, "name");
    if (!name) throw new Error("Name is required.");
    const kind = str(f, "kind") === "department" ? "department" : "campus";
    if (str(f, "id")) await tx.q("update branches set name = $2, city = $3, kind = $4 where id = $1", [str(f, "id"), name, opt(f, "city"), kind]);
    else await tx.q("insert into branches (institution_id, name, city, kind) values ($1,$2,$3,$4)", [u.institutionId, name, opt(f, "city"), kind]);
    await audit(u, tx, "admin.branch.save", { name });
  });
}

export async function deleteBranch(id: string): Promise<AdminState> {
  const u = await requireUser("management");
  return run(u, "/app/admin/structure", async (tx) => {
    if (await tx.one("select 1 from sections where branch_id = $1", [id])) throw new Error("Remove or move this branch's sections first.");
    await tx.q("delete from branches where id = $1", [id]);
    await audit(u, tx, "admin.branch.delete", { id });
    return { message: "Branch removed." };
  });
}

export async function saveSection(_: AdminState, f: FormData): Promise<AdminState> {
  const u = await admin();
  return run(u, "/app/admin/structure", async (tx) => {
    const branchId = str(f, "branch_id");
    await assertBranch(u, tx, branchId);
    const grade = str(f, "grade"), name = str(f, "name");
    if (!grade || !name) throw new Error("Class/programme and section name are required.");
    const year = str(f, "academic_year") || "2026-27";
    if (str(f, "id")) await tx.q("update sections set branch_id = $2, grade = $3, name = $4, academic_year = $5 where id = $1", [str(f, "id"), branchId, grade, name, year]);
    else {
      if (await tx.one("select 1 from sections where branch_id = $1 and grade = $2 and name = $3 and academic_year = $4", [branchId, grade, name, year])) throw new Error("That section already exists.");
      await tx.q("insert into sections (institution_id, branch_id, grade, name, academic_year) values ($1,$2,$3,$4,$5)", [u.institutionId, branchId, grade, name, year]);
    }
    await audit(u, tx, "admin.section.save", { grade, name });
  });
}

export async function deleteSection(id: string): Promise<AdminState> {
  const u = await admin();
  return run(u, "/app/admin/structure", async (tx) => {
    const s = await tx.one<{ branch_id: string }>("select branch_id from sections where id = $1", [id]);
    if (!s) throw new Error("Not found");
    await assertBranch(u, tx, s.branch_id);
    if (await tx.one("select 1 from student_profiles where section_id = $1", [id])) throw new Error("Move this section's students first.");
    await tx.q("delete from sections where id = $1", [id]);
    return { message: "Section removed." };
  });
}

// ───────────── subjects & syllabus ─────────────

export async function saveSubject(_: AdminState, f: FormData): Promise<AdminState> {
  const u = await admin();
  return run(u, "/app/admin/subjects", async (tx) => {
    const name = str(f, "name"), grade = str(f, "grade");
    if (!name || !grade) throw new Error("Subject name and class/programme are required.");
    if (str(f, "id")) await tx.q("update subjects set name = $2, code = $3, grade = $4 where id = $1", [str(f, "id"), name, opt(f, "code"), grade]);
    else await tx.q("insert into subjects (institution_id, name, code, grade) values ($1,$2,$3,$4)", [u.institutionId, name, opt(f, "code"), grade]);
    await audit(u, tx, "admin.subject.save", { name, grade });
  });
}

export async function deleteSubject(id: string): Promise<AdminState> {
  const u = await requireUser("management", "principal");
  return run(u, "/app/admin/subjects", async (tx) => {
    if (await tx.one("select 1 from responses r join questions q on q.id = r.question_id where q.subject_id = $1 limit 1", [id]))
      throw new Error("Students have already answered questions in this subject; it can't be deleted.");
    await tx.q("delete from subjects where id = $1", [id]);
    return { message: "Subject removed." };
  });
}

export async function saveTopic(_: AdminState, f: FormData): Promise<AdminState> {
  const u = await admin();
  const subjectId = str(f, "subject_id");
  return run(u, `/app/admin/subjects/${subjectId}`, async (tx) => {
    const name = str(f, "name");
    if (!name) throw new Error("Name is required.");
    const parent = opt(f, "parent_id");
    if (str(f, "id")) {
      await tx.q("update topics set name = $2, position = $3 where id = $1", [str(f, "id"), name, Number(f.get("position") ?? 0)]);
    } else {
      const pos = await tx.one<{ p: number }>("select coalesce(max(position) + 1, 0)::int as p from topics where subject_id = $1 and parent_id is not distinct from $2", [subjectId, parent]);
      await tx.q("insert into topics (institution_id, subject_id, parent_id, name, position) values ($1,$2,$3,$4,$5)", [u.institutionId, subjectId, parent, name, pos!.p]);
    }
  });
}

export async function deleteTopic(id: string, subjectId: string): Promise<AdminState> {
  const u = await admin();
  return run(u, `/app/admin/subjects/${subjectId}`, async (tx) => {
    await tx.q("delete from topics where id = $1", [id]);
    return { message: "Removed." };
  });
}

/** Paste a syllabus (or table of contents) and turn it into chapters & sub-topics. */
export async function importSyllabus(subjectId: string, _: AdminState, f: FormData): Promise<AdminState> {
  const u = await admin();
  const text = str(f, "syllabus");
  if (text.length < 10) return { error: "Paste the syllabus or table of contents first." };
  let chapters: { name: string; subtopics: string[] }[] = [];
  try {
    const out = await chatJson<{ chapters: { name: string; subtopics: string[] }[] }>([
      { role: "system", content: 'Convert the syllabus into JSON {"chapters":[{"name":"chapter/unit title","subtopics":["teachable sub-topic", "..."]}]}. Keep the original order and wording, drop page numbers, marks and periods. 2–8 sub-topics per chapter; if a chapter lists none, split it into its natural sub-topics.' },
      { role: "user", content: text.slice(0, 12000) },
    ], { temperature: 0.1 });
    if (out?.chapters) chapters = out.chapters;
  } catch {
    /* fall back to the line format below */
  }
  if (!chapters.length) {
    // Line format: a line is a chapter; lines starting with -, *, •, or indentation are its sub-topics
    for (const line of text.split(/\r?\n/)) {
      if (!line.trim()) continue;
      const sub = /^(\s+|[-*•]\s*)/.test(line);
      const name = line.replace(/^\s*([-*•]|\d+[.)])?\s*/, "").trim();
      if (!name) continue;
      if (sub && chapters.length) chapters[chapters.length - 1].subtopics.push(name);
      else chapters.push({ name, subtopics: [] });
    }
  }
  if (!chapters.length) return { error: "Couldn't find any chapters in that text." };
  return run(u, `/app/admin/subjects/${subjectId}`, async (tx) => {
    const base = await tx.one<{ p: number }>("select coalesce(max(position) + 1, 0)::int as p from topics where subject_id = $1 and parent_id is null", [subjectId]);
    let n = 0;
    for (const [i, c] of chapters.entries()) {
      const ch = await tx.one<{ id: string }>("insert into topics (institution_id, subject_id, parent_id, name, position) values ($1,$2,null,$3,$4) returning id", [u.institutionId, subjectId, c.name.slice(0, 200), base!.p + i]);
      const subs = c.subtopics.length ? c.subtopics : [c.name];
      for (const [j, s] of subs.entries()) { await tx.q("insert into topics (institution_id, subject_id, parent_id, name, position) values ($1,$2,$3,$4,$5)", [u.institutionId, subjectId, ch!.id, s.slice(0, 200), j]); n++; }
    }
    await audit(u, tx, "admin.syllabus.import", { subjectId, chapters: chapters.length });
    return { message: `Imported ${chapters.length} chapters and ${n} sub-topics.` };
  });
}

// ───────────── outcomes (OBE) ─────────────

export async function saveOutcome(_: AdminState, f: FormData): Promise<AdminState> {
  const u = await admin();
  const subjectId = opt(f, "subject_id");
  return run(u, subjectId ? `/app/admin/subjects/${subjectId}` : "/app/admin/outcomes", async (tx) => {
    const code = str(f, "code").toUpperCase(), desc = str(f, "description");
    if (!code || !desc) throw new Error("Code and statement are required.");
    if (subjectId) await tx.q("insert into course_outcomes (institution_id, subject_id, code, description) values ($1,$2,$3,$4)", [u.institutionId, subjectId, code, desc]);
    else await tx.q("insert into program_outcomes (institution_id, code, description) values ($1,$2,$3)", [u.institutionId, code, desc]);
  });
}

export async function deleteOutcome(kind: "co" | "po", id: string, path: string): Promise<AdminState> {
  const u = await admin();
  return run(u, path, async (tx) => {
    await tx.q(`delete from ${kind === "co" ? "course_outcomes" : "program_outcomes"} where id = $1`, [id]);
    return { message: "Removed." };
  });
}

export async function saveCoPoMatrix(subjectId: string, _: AdminState, f: FormData): Promise<AdminState> {
  const u = await admin();
  return run(u, `/app/admin/subjects/${subjectId}`, async (tx) => {
    const cos = await tx.q<{ id: string }>("select id from course_outcomes where subject_id = $1", [subjectId]);
    const pos = await tx.q<{ id: string }>("select id from program_outcomes");
    await tx.q("delete from co_po_map where co_id = any($1::uuid[])", [cos.map((c) => c.id)]);
    for (const c of cos) for (const p of pos) {
      const v = Number(f.get(`m_${c.id}_${p.id}`) ?? 0);
      if (v >= 1 && v <= 3) await tx.q("insert into co_po_map (institution_id, co_id, po_id, level) values ($1,$2,$3,$4)", [u.institutionId, c.id, p.id, v]);
    }
    return { message: "CO-PO mapping saved." };
  });
}

// ───────────── teaching assignments ─────────────

export async function addAssignment(_: AdminState, f: FormData): Promise<AdminState> {
  const u = await admin();
  return run(u, "/app/admin/assignments", async (tx) => {
    const sec = await tx.one<{ branch_id: string }>("select branch_id from sections where id = $1", [str(f, "section_id")]);
    if (!sec) throw new Error("Choose a section.");
    await assertBranch(u, tx, sec.branch_id);
    const t = await tx.one("select 1 from users where id = $1 and role in ('teacher','hod','principal') and active", [str(f, "teacher_id")]);
    if (!t) throw new Error("Choose a teacher.");
    await tx.q(
      "insert into teacher_assignments (institution_id, teacher_id, section_id, subject_id) values ($1,$2,$3,$4) on conflict do nothing",
      [u.institutionId, str(f, "teacher_id"), str(f, "section_id"), str(f, "subject_id")],
    );
    return { message: "Assigned." };
  });
}

export async function removeAssignment(teacherId: string, sectionId: string, subjectId: string): Promise<AdminState> {
  const u = await admin();
  return run(u, "/app/admin/assignments", async (tx) => {
    await tx.q("delete from teacher_assignments where teacher_id = $1 and section_id = $2 and subject_id = $3", [teacherId, sectionId, subjectId]);
    return { message: "Removed." };
  });
}

// ───────────── people ─────────────

const STAFF_ROLES: Role[] = ["management", "principal", "hod", "teacher"];

async function inviteByEmail(created: { id: string; email: string | null; name: string }[]) {
  let sent = 0;
  for (const c of created) {
    if (!c.email) continue;
    const token = await createToken(c.id, "invite", 24 * 7);
    if (await sendEmail(c.email, "You're invited to Mind Masters", `Hi ${c.name},\n\nYour school has created a Mind Masters account for you. Set your password here (valid 7 days):\n${appUrl()}/invite/${token}\n`)) sent++;
  }
  return sent;
}

export async function addStaff(_: AdminState, f: FormData): Promise<AdminState> {
  const u = await admin();
  const role = str(f, "role") as Role;
  if (!STAFF_ROLES.includes(role)) return { error: "Choose a role." };
  if (role === "management" && u.role !== "management") return { error: "Only management can add management users." };
  let created: { id: string; email: string | null; name: string } | null = null;
  const r = await run(u, "/app/admin/staff", async (tx) => {
    const branchId = role === "management" ? null : opt(f, "branch_id");
    if (role !== "management" && !branchId) throw new Error("Choose a branch / department.");
    await assertBranch(u, tx, branchId);
    const p = await createPerson(tx, u.institutionId, { role, name: str(f, "name"), branchId, email: opt(f, "email"), phone: opt(f, "phone") });
    created = { id: p.id, email: opt(f, "email"), name: str(f, "name") };
    await audit(u, tx, "admin.staff.add", { role, name: str(f, "name") });
    return { message: `${str(f, "name")} added.`, credentials: [p.credential] };
  });
  if (created && !r?.error) {
    const sent = await inviteByEmail([created]);
    if (sent && r) r.message += " An invite email was sent too.";
  }
  return r;
}

export async function updateStaff(id: string, _: AdminState, f: FormData): Promise<AdminState> {
  const u = await admin();
  return run(u, "/app/admin/staff", async (tx) => {
    const cur = await tx.one<{ branch_id: string | null; role: string }>("select branch_id, role from users where id = $1", [id]);
    if (!cur) throw new Error("Not found");
    await assertBranch(u, tx, cur.branch_id);
    const role = str(f, "role") as Role;
    if (!STAFF_ROLES.includes(role) || (role === "management" && u.role !== "management")) throw new Error("Invalid role.");
    const branchId = role === "management" ? null : opt(f, "branch_id");
    await assertBranch(u, tx, branchId);
    await tx.q("update users set name = $2, role = $3, branch_id = $4, email = $5, phone = $6 where id = $1",
      [id, str(f, "name"), role, branchId, opt(f, "email")?.toLowerCase() ?? null, opt(f, "phone") ? normalizePhone(str(f, "phone")) : null]);
    await audit(u, tx, "admin.staff.update", { id, role });
  });
}

export async function setActive(id: string, active: boolean, path: string): Promise<AdminState> {
  const u = await admin();
  if (id === u.id) return { error: "You can't deactivate yourself." };
  return run(u, path, async (tx) => {
    const t = await tx.one<{ branch_id: string | null; role: string }>("select branch_id, role from users where id = $1", [id]);
    if (!t) throw new Error("Not found");
    if (t.role === "management" && u.role !== "management") throw new Error("Not allowed.");
    if (u.role !== "management") await assertBranch(u, tx, t.branch_id);
    await tx.q("update users set active = $2 where id = $1", [id, active]);
    await audit(u, tx, active ? "admin.user.activate" : "admin.user.deactivate", { id });
    return { message: active ? "Account re-activated." : "Account deactivated. They can no longer sign in." };
  });
}

export async function resetUserPassword(id: string, path: string): Promise<AdminState> {
  const u = await admin();
  const pw = tempPassword();
  let info: { name: string; role: Role; login: string } | null = null;
  const r = await run(u, path, async (tx) => {
    const t = await tx.one<{ name: string; role: Role; email: string | null; username: string | null; phone: string | null; branch_id: string | null }>(
      "select name, role, email, username, phone, branch_id from users where id = $1", [id]);
    if (!t) throw new Error("Not found");
    if (t.role === "management" && u.role !== "management") throw new Error("Not allowed.");
    if (u.role !== "management") await assertBranch(u, tx, t.branch_id);
    await tx.q("update users set password_hash = $2, must_change_password = true where id = $1", [id, await hashPassword(pw, 8)]);
    await audit(u, tx, "admin.user.reset_password", { id });
    info = { name: t.name, role: t.role, login: t.username ?? t.email ?? t.phone ?? "" };
  });
  if (r?.error || !info) return r;
  const i = info as { name: string; role: Role; login: string };
  return { message: "Temporary password created. Their old sessions are signed out.", credentials: [{ ...i, password: pw }] };
}

export async function addStudent(_: AdminState, f: FormData): Promise<AdminState> {
  const u = await admin();
  return run(u, "/app/admin/students", async (tx) => {
    const creds = await createStudent(u, tx, {
      name: str(f, "name"), admission_no: str(f, "admission_no"), gender: str(f, "gender"), date_of_birth: str(f, "date_of_birth"),
      section_id: str(f, "section_id"), roll_no: str(f, "roll_no"), guardian_name: str(f, "guardian_name"),
      guardian_phone: str(f, "guardian_phone"), guardian_email: str(f, "guardian_email"), guardian_language: str(f, "guardian_language"),
    });
    await audit(u, tx, "admin.student.add", { name: str(f, "name") });
    return { message: `${str(f, "name")} enrolled.`, credentials: creds };
  });
}

type StudentRow = {
  name: string; admission_no: string; gender: string; date_of_birth: string; section_id: string; roll_no: string;
  guardian_name: string; guardian_phone: string; guardian_email: string; guardian_language: string;
};

async function createStudent(u: User, tx: Tx, s: StudentRow): Promise<Credential[]> {
  if (!s.name) throw new Error("Student name is required.");
  if (!s.admission_no) throw new Error(`${s.name}: admission / roll number is required.`);
  const sec = await tx.one<{ branch_id: string }>("select branch_id from sections where id = $1", [s.section_id]);
  if (!sec) throw new Error(`${s.name}: section not found.`);
  await assertBranch(u, tx, sec.branch_id);
  if (await tx.one("select 1 from student_profiles where admission_no = $1", [s.admission_no])) throw new Error(`${s.name}: admission no. ${s.admission_no} already exists.`);
  const code = await institutionCode(tx, u.institutionId);
  const creds: Credential[] = [];
  const student = await createPerson(tx, u.institutionId, { role: "student", name: s.name, branchId: sec.branch_id, username: `${code}-${s.admission_no}`.toLowerCase() });
  creds.push(student.credential);
  let guardianId: string | null = null;
  if (s.guardian_phone || s.guardian_email) {
    const phone = s.guardian_phone ? normalizePhone(s.guardian_phone) : null;
    // siblings share one parent account
    const existing = await tx.one<{ id: string }>(
      "select id from users where role = 'parent' and ((phone is not null and phone = $1) or (email is not null and lower(email) = lower($2))) limit 1",
      [phone, s.guardian_email || null]);
    if (existing) guardianId = existing.id;
    else {
      const g = await createPerson(tx, u.institutionId, {
        role: "parent", name: s.guardian_name || `Parent of ${s.name.split(" ")[0]}`, branchId: sec.branch_id,
        phone, email: s.guardian_email || null, lang: ["en", "te", "hi", "ta", "kn", "mr"].includes(s.guardian_language) ? s.guardian_language : "en",
      });
      guardianId = g.id;
      creds.push(g.credential);
    }
  }
  const g = s.gender.toUpperCase().slice(0, 1);
  await tx.q(
    `insert into student_profiles (user_id, institution_id, section_id, roll_no, gender, guardian_id, admission_no, date_of_birth)
     values ($1,$2,$3,$4,$5,$6,$7,$8)`,
    [student.id, u.institutionId, s.section_id, s.roll_no || s.admission_no, ["M", "F", "O"].includes(g) ? g : null, guardianId, s.admission_no, s.date_of_birth || null],
  );
  return creds;
}

export async function updateStudent(id: string, _: AdminState, f: FormData): Promise<AdminState> {
  const u = await admin();
  return run(u, "/app/admin/students", async (tx) => {
    const cur = await tx.one<{ branch_id: string }>("select s.branch_id from student_profiles sp join sections s on s.id = sp.section_id where sp.user_id = $1", [id]);
    if (!cur) throw new Error("Not found");
    await assertBranch(u, tx, cur.branch_id);
    const sec = await tx.one<{ branch_id: string }>("select branch_id from sections where id = $1", [str(f, "section_id")]);
    if (!sec) throw new Error("Choose a section.");
    await assertBranch(u, tx, sec.branch_id);
    await tx.q("update users set name = $2, branch_id = $3 where id = $1", [id, str(f, "name"), sec.branch_id]);
    const g = str(f, "gender").toUpperCase();
    await tx.q("update student_profiles set section_id = $2, roll_no = $3, gender = $4, admission_no = $5, date_of_birth = $6 where user_id = $1",
      [id, str(f, "section_id"), str(f, "roll_no"), ["M", "F", "O"].includes(g) ? g : null, opt(f, "admission_no"), opt(f, "date_of_birth")]);
    await audit(u, tx, "admin.student.update", { id });
  });
}

/**
 * CSV columns: admission_no, name, gender, date_of_birth, class, section, roll_no,
 *              guardian_name, guardian_phone, guardian_email, guardian_language
 * Every row is validated first; nothing is saved unless all rows are valid.
 */
export async function importStudents(_: AdminState, f: FormData): Promise<AdminState> {
  const u = await admin();
  const file = f.get("file");
  const text = file instanceof File && file.size ? await file.text() : str(f, "csv");
  const rows = parseCsv(text);
  if (!rows.length) return { error: "The file is empty or has no header row." };
  if (rows.length > 3000) return { error: "Import at most 3,000 students per file." };
  const branchId = opt(f, "branch_id") ?? adminBranch(u);
  return run(u, "/app/admin/students", async (tx) => {
    if (branchId) await assertBranch(u, tx, branchId);
    const sections = await tx.q<{ id: string; branch_id: string; grade: string; name: string }>("select id, branch_id, grade, name from sections where ($1::uuid is null or branch_id = $1)", [branchId]);
    const creds: Credential[] = [];
    for (const [i, r] of rows.entries()) {
      const grade = (r.class ?? r.grade ?? "").toLowerCase(), secName = (r.section ?? "").toLowerCase();
      const matches = sections.filter((s) => s.grade.toLowerCase() === grade && s.name.toLowerCase() === secName);
      if (matches.length !== 1)
        throw new Error(`Row ${i + 2} (${r.name || "no name"}): ${matches.length ? "section exists in several branches; choose a branch for this import" : `no section "${r.class ?? r.grade} ${r.section}"`}.`);
      try {
        creds.push(...(await createStudent(u, tx, {
          name: r.name ?? "", admission_no: r.admission_no ?? r.admission ?? "", gender: r.gender ?? "", date_of_birth: r.date_of_birth ?? r.dob ?? "",
          section_id: matches[0].id, roll_no: r.roll_no ?? r.roll ?? "", guardian_name: r.guardian_name ?? r.parent_name ?? "",
          guardian_phone: r.guardian_phone ?? r.parent_phone ?? r.mobile ?? "", guardian_email: r.guardian_email ?? r.parent_email ?? "",
          guardian_language: (r.guardian_language ?? r.language ?? "en").toLowerCase(),
        })));
      } catch (e) {
        throw new Error(`Row ${i + 2}: ${friendly(e)}`);
      }
    }
    await audit(u, tx, "admin.student.import", { rows: rows.length });
    return { message: `Imported ${rows.length} students (${creds.length} new accounts). Download the credentials now; passwords are not shown again.`, credentials: creds };
  });
}

/** CSV columns: name, role (teacher/hod/principal), branch, email, phone */
export async function importStaff(_: AdminState, f: FormData): Promise<AdminState> {
  const u = await admin();
  const file = f.get("file");
  const rows = parseCsv(file instanceof File && file.size ? await file.text() : str(f, "csv"));
  if (!rows.length) return { error: "The file is empty or has no header row." };
  const created: { id: string; email: string | null; name: string }[] = [];
  const r = await run(u, "/app/admin/staff", async (tx) => {
    const branches = await tx.q<{ id: string; name: string }>("select id, name from branches");
    const creds: Credential[] = [];
    for (const [i, row] of rows.entries()) {
      const role = (row.role || "teacher").toLowerCase() as Role;
      if (!["teacher", "hod", "principal"].includes(role)) throw new Error(`Row ${i + 2}: role must be teacher, hod or principal.`);
      const b = branches.find((x) => x.name.toLowerCase() === (row.branch ?? row.department ?? "").toLowerCase()) ?? (branches.length === 1 ? branches[0] : null);
      if (!b) throw new Error(`Row ${i + 2}: unknown branch "${row.branch ?? ""}".`);
      try {
        await assertBranch(u, tx, b.id);
        const p = await createPerson(tx, u.institutionId, { role, name: row.name ?? "", branchId: b.id, email: row.email || null, phone: row.phone || row.mobile || null });
        creds.push(p.credential);
        created.push({ id: p.id, email: row.email || null, name: row.name ?? "" });
      } catch (e) {
        throw new Error(`Row ${i + 2}: ${friendly(e)}`);
      }
    }
    await audit(u, tx, "admin.staff.import", { rows: rows.length });
    return { message: `Imported ${rows.length} staff.`, credentials: creds };
  });
  if (!r?.error && created.length) {
    const sent = await inviteByEmail(created);
    if (sent && r) r.message += ` ${sent} invite emails sent.`;
  }
  return r;
}

// ───────────── institution ─────────────

export async function saveInstitutionProfile(_: AdminState, f: FormData): Promise<AdminState> {
  const u = await requireUser("management");
  return run(u, "/app/admin/institution", async (tx) => {
    if (!str(f, "name")) throw new Error("Name is required.");
    await tx.q(
      `update institutions set name = $2, board = $3, address = $4, contact_phone = $5, contact_email = $6, tutor_enabled = $7, default_language = $8 where id = $1`,
      [u.institutionId, str(f, "name"), opt(f, "board"), opt(f, "address"), opt(f, "contact_phone"), opt(f, "contact_email"), f.get("tutor_enabled") === "on", str(f, "default_language") || "en"],
    );
    await audit(u, tx, "admin.institution.update");
  });
}

export async function savePaymentSettings(_: AdminState, f: FormData): Promise<AdminState> {
  const u = await requireUser("management");
  return run(u, "/app/admin/institution", async (tx) => {
    const keyId = str(f, "razorpay_key_id");
    if (keyId && !/^rzp_(test|live)_/.test(keyId)) throw new Error("Razorpay key IDs start with rzp_test_ or rzp_live_.");
    const secret = str(f, "razorpay_key_secret"), wh = str(f, "razorpay_webhook_secret");
    await tx.q(
      `update institutions set razorpay_key_id = $2,
         razorpay_key_secret_enc = case when $3::text = '' then razorpay_key_secret_enc else $3 end,
         razorpay_webhook_secret_enc = case when $4::text = '' then razorpay_webhook_secret_enc else $4 end
       where id = $1`,
      [u.institutionId, keyId || null, secret ? encrypt(secret) : "", wh ? encrypt(wh) : ""],
    );
    await audit(u, tx, "admin.payments.update", { keyId });
    return { message: "Payment settings saved." };
  });
}

/** Class self check-in: on/off, and an optional campus geofence per branch / department. */
export async function saveCheckinSettings(_: AdminState, f: FormData): Promise<AdminState> {
  const u = await requireUser("management");
  return run(u, "/app/admin/institution", async (tx) => {
    await tx.q("update institutions set self_checkin = $2 where id = $1", [u.institutionId, f.get("self_checkin") === "on"]);
    const branches = await tx.q<{ id: string; name: string }>("select id, name from branches");
    for (const b of branches) {
      const lat = str(f, `lat_${b.id}`), lng = str(f, `lng_${b.id}`), rad = Math.round(Number(str(f, `radius_${b.id}`) || 200));
      if (!lat && !lng) { await tx.q("update branches set geo_lat = null, geo_lng = null, geo_radius_m = $2 where id = $1", [b.id, rad >= 30 && rad <= 5000 ? rad : 200]); continue; }
      const la = Number(lat), ln = Number(lng);
      if (!(Math.abs(la) <= 90 && Math.abs(ln) <= 180) || !lat || !lng) throw new Error(`${b.name}: enter both latitude and longitude, e.g. 17.4486 and 78.3908.`);
      if (!(rad >= 30 && rad <= 5000)) throw new Error(`${b.name}: radius must be between 30 and 5000 metres.`);
      await tx.q("update branches set geo_lat = $2, geo_lng = $3, geo_radius_m = $4 where id = $1", [b.id, la, ln, rad]);
    }
    await audit(u, tx, "admin.checkin.update", { on: f.get("self_checkin") === "on" });
  });
}
