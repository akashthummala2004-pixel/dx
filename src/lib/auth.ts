import "server-only";
import { cache } from "react";
import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { SignJWT, jwtVerify } from "jose";
import bcrypt from "bcryptjs";
import { createHash, randomBytes } from "node:crypto";
import { system, tenant, type Tx } from "./db";

export type Role = "management" | "principal" | "hod" | "teacher" | "student" | "parent";

export interface User {
  id: string;
  institutionId: string;
  institutionName: string;
  institutionKind: "school" | "college";
  /** Students check in to classes themselves (selfie + location + projector QR). On for colleges by default. */
  selfCheckin: boolean;
  branchId: string | null;
  role: Role;
  name: string;
  email: string;
  lang: string;
  mustChangePassword: boolean;
}

const COOKIE = "mm_session";
if (process.env.NODE_ENV === "production" && !process.env.SESSION_SECRET && process.env.NEXT_PHASE !== "phase-production-build")
  throw new Error("SESSION_SECRET must be set in production (any random string of 32+ characters).");
const secret = new TextEncoder().encode(
  process.env.SESSION_SECRET ?? "dev-only-secret-change-me-in-production-please-32+",
);

const MAX_FAILS = 8; // per identifier per 15 minutes
export const MIN_PASSWORD = 8;

/** Fingerprint of the password hash: changing the password invalidates existing sessions. */
const pwv = (hash: string) => createHash("sha256").update(hash).digest("base64url").slice(0, 12);

export const normalizePhone = (p: string) => {
  const d = p.replace(/\D/g, "");
  return d.length === 10 ? `+91${d}` : d.length === 12 && d.startsWith("91") ? `+${d}` : p.trim();
};

export type LoginResult = { ok: true; user: User } | { ok: false; error: string };

/** Sign in with email, username or mobile number. */
export async function login(identifier: string, password: string, ip?: string): Promise<LoginResult> {
  const id = identifier.trim();
  if (!id || !password) return { ok: false, error: "Enter your login ID and password." };
  const fails = await system((tx) =>
    tx.one<{ n: number }>("select count(*)::int as n from login_attempts where identifier = lower($1) and not success and at > now() - interval '15 minutes'", [id]),
  );
  if ((fails?.n ?? 0) >= MAX_FAILS) return { ok: false, error: "Too many failed attempts. Try again in 15 minutes or reset your password." };

  const candidates = await system((tx) =>
    tx.q<{ id: string; password_hash: string; active: boolean }>(
      `select id, password_hash, active from users
       where lower(email) = lower($1) or lower(username) = lower($1) or phone = $2`,
      [id, normalizePhone(id)],
    ),
  );
  let match: { id: string; password_hash: string; active: boolean } | null = null;
  for (const c of candidates) if (await bcrypt.compare(password, c.password_hash)) { match = c; break; }
  await system((tx) => tx.q("insert into login_attempts (identifier, ip, success) values (lower($1), $2, $3)", [id, ip ?? null, !!match?.active]));
  if (!match) return { ok: false, error: "Wrong login ID or password." };
  if (!match.active) return { ok: false, error: "This account has been deactivated. Contact your school office." };
  await system((tx) => tx.q("update users set last_login_at = now() where id = $1", [match.id]));
  await startSession(match.id, match.password_hash);
  const user = await loadUser(match.id);
  return user ? { ok: true, user } : { ok: false, error: "Account not found." };
}

async function startSession(userId: string, passwordHash: string) {
  const token = await new SignJWT({ sub: userId, pv: pwv(passwordHash) })
    .setProtectedHeader({ alg: "HS256" })
    .setIssuedAt()
    .setExpirationTime("12h")
    .sign(secret);
  (await cookies()).set(COOKIE, token, {
    httpOnly: true,
    sameSite: "lax",
    secure: process.env.NODE_ENV === "production",
    path: "/",
    maxAge: 60 * 60 * 12,
  });
}

export async function logout() {
  (await cookies()).delete(COOKIE);
}

async function loadUser(id: string, pv?: unknown): Promise<User | null> {
  const r = await system((tx) =>
    tx.one<{
      id: string; institution_id: string; institution_name: string; kind: "school" | "college"; self_checkin: boolean;
      branch_id: string | null; role: Role; name: string; email: string | null; username: string | null; phone: string | null;
      preferred_language: string; must_change_password: boolean; active: boolean; password_hash: string;
    }>(
      `select u.id, u.institution_id, i.name as institution_name, i.kind, i.self_checkin, u.branch_id, u.role, u.name, u.email, u.username, u.phone,
              u.preferred_language, u.must_change_password, u.active, u.password_hash
       from users u join institutions i on i.id = u.institution_id where u.id = $1`,
      [id],
    ),
  );
  if (!r || !r.active) return null;
  if (pv !== undefined && pv !== pwv(r.password_hash)) return null; // password changed since login
  return {
    id: r.id, institutionId: r.institution_id, institutionName: r.institution_name,
    institutionKind: r.kind, selfCheckin: !!r.self_checkin, branchId: r.branch_id, role: r.role, name: r.name,
    email: r.email ?? r.username ?? r.phone ?? "", lang: r.preferred_language, mustChangePassword: r.must_change_password,
  };
}

/** Current user or null. Deduplicated per request. */
export const getUser = cache(async (): Promise<User | null> => {
  const token = (await cookies()).get(COOKIE)?.value;
  if (!token) return null;
  try {
    const { payload } = await jwtVerify(token, secret);
    return payload.sub ? loadUser(payload.sub, payload.pv ?? null) : null;
  } catch {
    return null;
  }
});

export async function requireUser(...roles: Role[]): Promise<User> {
  const u = await getUser();
  if (!u) redirect("/login");
  if (roles.length && !roles.includes(u.role)) redirect("/app?denied=1");
  return u;
}

// ───────── passwords & one-time tokens ─────────

/** cost 10 for real passwords; temporary ones (must be changed at first login) use 8 so bulk imports stay fast. */
export const hashPassword = (pw: string, cost = 10) => bcrypt.hash(pw, cost);

export function passwordProblem(pw: string): string | null {
  if (pw.length < MIN_PASSWORD) return `Use at least ${MIN_PASSWORD} characters.`;
  if (!/[A-Za-z]/.test(pw) || !/\d/.test(pw)) return "Use both letters and numbers.";
  return null;
}

/** Readable temporary password, e.g. "kite-4827-moon". */
export function tempPassword() {
  const words = "kite moon star lake tree rain sun leaf hill bird ship rose sand wind gold blue".split(" ");
  const pick = () => words[randomBytes(1)[0] % words.length];
  return `${pick()}-${1000 + (randomBytes(2).readUInt16BE() % 9000)}-${pick()}`;
}

/** Set a password; re-issues the session when the user changes their own. */
export async function setPassword(userId: string, pw: string, opts: { mustChange?: boolean; signIn?: boolean } = {}) {
  const hash = await hashPassword(pw);
  await system((tx) => tx.q("update users set password_hash = $2, must_change_password = $3 where id = $1", [userId, hash, !!opts.mustChange]));
  if (opts.signIn) await startSession(userId, hash);
}

const sha = (s: string) => createHash("sha256").update(s).digest("hex");

export async function createToken(userId: string, purpose: "invite" | "reset", hours: number) {
  const raw = randomBytes(32).toString("base64url");
  await system(async (tx) => {
    await tx.q("update auth_tokens set used_at = now() where user_id = $1 and purpose = $2 and used_at is null", [userId, purpose]);
    await tx.q("insert into auth_tokens (user_id, purpose, token_hash, expires_at) values ($1,$2,$3, now() + make_interval(hours => $4))", [userId, purpose, sha(raw), hours]);
  });
  return raw;
}

export async function peekToken(raw: string, purpose: "invite" | "reset") {
  return system((tx) =>
    tx.one<{ user_id: string; name: string }>(
      `select t.user_id, u.name from auth_tokens t join users u on u.id = t.user_id
       where t.token_hash = $1 and t.purpose = $2 and t.used_at is null and t.expires_at > now() and u.active`,
      [sha(raw), purpose],
    ),
  );
}

export async function consumeToken(raw: string, purpose: "invite" | "reset") {
  return system(async (tx) => {
    const t = await tx.one<{ user_id: string }>(
      "update auth_tokens set used_at = now() where token_hash = $1 and purpose = $2 and used_at is null and expires_at > now() returning user_id",
      [sha(raw), purpose],
    );
    return t?.user_id ?? null;
  });
}

export function appUrl() {
  return (process.env.APP_URL ?? (process.env.VERCEL_URL ? `https://${process.env.VERCEL_URL}` : "http://localhost:3000")).replace(/\/$/, "");
}

/** Run queries for this user under RLS. */
export function db<T>(u: User, fn: (tx: Tx) => Promise<T>) {
  return tenant({ institutionId: u.institutionId, userId: u.id, role: u.role }, fn);
}

export const isStaff = (r: Role) => r === "teacher" || r === "hod" || r === "principal" || r === "management";
export const isLeader = (r: Role) => r === "hod" || r === "principal" || r === "management";

/**
 * Sections this user may see in analytics:
 * management → all, principal/hod → own branch/department, teacher → assigned sections.
 */
export async function visibleSectionIds(u: User, tx: Tx): Promise<string[]> {
  let rows: { id: string }[];
  if (u.role === "management") rows = await tx.q("select id from sections");
  else if (u.role === "principal" || u.role === "hod")
    rows = await tx.q("select id from sections where branch_id = $1", [u.branchId]);
  else if (u.role === "teacher")
    rows = await tx.q("select distinct section_id as id from teacher_assignments where teacher_id = $1", [u.id]);
  else rows = [];
  return rows.map((r) => r.id);
}

export async function audit(u: User, tx: Tx, action: string, detail?: unknown) {
  await tx.q("insert into audit_log (institution_id, user_id, action, detail) values ($1,$2,$3,$4)", [
    u.institutionId, u.id, action, detail ? JSON.stringify(detail) : null,
  ]);
}
