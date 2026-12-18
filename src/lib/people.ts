import "server-only";
import type { Tx } from "./db";
import { hashPassword, normalizePhone, tempPassword, type Role, type User } from "./auth";

export interface NewPerson {
  role: Role;
  name: string;
  branchId: string | null;
  email?: string | null;
  phone?: string | null;
  username?: string | null;
  lang?: string;
}

export interface Credential { name: string; role: Role; login: string; password: string }

/**
 * Creates a user with a temporary password they must change at first sign-in.
 * Returns the one-time credential so the office can hand it over (credential slip / CSV).
 */
export async function createPerson(tx: Tx, institutionId: string, p: NewPerson): Promise<{ id: string; credential: Credential }> {
  const email = p.email?.trim().toLowerCase() || null;
  const phone = p.phone?.trim() ? normalizePhone(p.phone) : null;
  const username = p.username?.trim().toLowerCase() || null;
  if (!email && !phone && !username) throw new Error(`${p.name}: needs an email, mobile number or username to sign in.`);
  if (email && (await tx.one("select 1 from users where lower(email) = $1", [email]))) throw new Error(`${p.name}: email ${email} is already in use.`);
  if (username && (await tx.one("select 1 from users where lower(username) = $1", [username]))) throw new Error(`${p.name}: username ${username} is already in use.`);
  const password = tempPassword();
  const r = await tx.one<{ id: string }>(
    `insert into users (institution_id, branch_id, role, name, email, phone, username, password_hash, preferred_language, must_change_password)
     values ($1,$2,$3,$4,$5,$6,$7,$8,$9,true) returning id`,
    [institutionId, p.branchId, p.role, p.name.trim(), email, phone, username, await hashPassword(password, 8), p.lang || "en"],
  );
  return { id: r!.id, credential: { name: p.name.trim(), role: p.role, login: username ?? email ?? phone!, password } };
}

/** Admin scope: management sees everything; principal/HOD only their own branch or department. */
export function adminBranch(u: User): string | null {
  return u.role === "management" ? null : u.branchId;
}

export async function assertBranch(u: User, tx: Tx, branchId: string | null) {
  const scope = adminBranch(u);
  if (scope && branchId !== scope) throw new Error("You can only manage your own branch.");
  if (branchId && !(await tx.one("select 1 from branches where id = $1", [branchId]))) throw new Error("Unknown branch.");
}

export async function institutionCode(tx: Tx, institutionId: string) {
  return (await tx.one<{ code: string }>("select code from institutions where id = $1", [institutionId]))!.code;
}

/** Turn database errors into messages an office administrator understands. */
export function friendly(e: unknown): string {
  const m = (e as Error)?.message ?? String(e);
  if (/users_email|users_email_ci/.test(m)) return "That email address is already registered.";
  if (/users_username/.test(m)) return "That username is already taken.";
  if (/student_admission/.test(m)) return "That admission number already exists.";
  if (/violates foreign key/.test(m)) return "This item is still in use elsewhere, so it can't be removed.";
  return m;
}
