"use server";

import bcrypt from "bcryptjs";
import { redirect } from "next/navigation";
import { system, bulkInsert } from "@/lib/db";
import {
  appUrl, consumeToken, createToken, getUser, hashPassword, login, normalizePhone, passwordProblem, setPassword,
} from "@/lib/auth";
import { sendEmail } from "@/lib/mail";
import { randomUUID } from "node:crypto";

type State = { error?: string; message?: string } | null;

export async function changePassword(_: State, form: FormData): Promise<State> {
  const u = await getUser();
  if (!u) redirect("/login");
  const current = String(form.get("current") ?? "");
  const next = String(form.get("password") ?? "");
  if (next !== String(form.get("confirm") ?? "")) return { error: "The two new passwords don't match." };
  const problem = passwordProblem(next);
  if (problem) return { error: problem };
  if (!u.mustChangePassword) {
    const row = await system((tx) => tx.one<{ password_hash: string }>("select password_hash from users where id = $1", [u.id]));
    if (!row || !(await bcrypt.compare(current, row.password_hash))) return { error: "Your current password is wrong." };
  }
  await setPassword(u.id, next, { signIn: true });
  redirect("/app?password=changed");
}

export async function requestReset(_: State, form: FormData): Promise<State> {
  const id = String(form.get("identifier") ?? "").trim();
  if (!id) return { error: "Enter your email, username or mobile number." };
  const users = await system((tx) =>
    tx.q<{ id: string; name: string; email: string | null }>(
      "select id, name, email from users where active and (lower(email) = lower($1) or lower(username) = lower($1) or phone = $2)",
      [id, normalizePhone(id)],
    ),
  );
  for (const u of users.filter((x) => x.email)) {
    const token = await createToken(u.id, "reset", 2);
    await sendEmail(u.email!, "Reset your Mind Masters password",
      `Hi ${u.name},\n\nUse this link within 2 hours to set a new password:\n${appUrl()}/reset/${token}\n\nIf you didn't ask for this, you can ignore this email.`);
  }
  // Same answer whether or not the account exists, so the form can't be used to discover accounts.
  return { message: "If that account has an email address, a reset link is on its way. Accounts without email (most students and parents) are reset by the school office." };
}

export async function completeToken(token: string, purpose: "invite" | "reset", _: State, form: FormData): Promise<State> {
  const pw = String(form.get("password") ?? "");
  if (pw !== String(form.get("confirm") ?? "")) return { error: "The two passwords don't match." };
  const problem = passwordProblem(pw);
  if (problem) return { error: problem };
  const userId = await consumeToken(token, purpose);
  if (!userId) return { error: "This link has expired or was already used. Ask for a new one." };
  await setPassword(userId, pw, { signIn: true });
  redirect("/app");
}

/** Self-service registration of a new institution and its first administrator. */
export async function registerInstitution(_: State, form: FormData): Promise<State> {
  if (process.env.ALLOW_SIGNUP === "false") return { error: "New registrations are closed. Contact Mind Masters to get started." };
  const f = (k: string) => String(form.get(k) ?? "").trim();
  const name = f("institution"), kind = f("kind"), board = f("board"), city = f("city");
  const admin = f("name"), email = f("email").toLowerCase(), phone = f("phone"), pw = f("password");
  if (!name || !admin || !email || !city) return { error: "Please fill in every field." };
  if (!["school", "college"].includes(kind)) return { error: "Choose school or college." };
  if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email)) return { error: "Enter a valid email address." };
  const problem = passwordProblem(pw);
  if (problem) return { error: problem };
  const taken = await system((tx) => tx.one("select 1 from users where lower(email) = $1", [email]));
  if (taken) return { error: "An account with this email already exists. Sign in instead." };

  const base = name.toLowerCase().replace(/[^a-z0-9]+/g, "").slice(0, 10) || "inst";
  const iid = randomUUID();
  const hash = await hashPassword(pw);
  await system(async (tx) => {
    let code = base;
    for (let i = 2; await tx.one("select 1 from institutions where code = $1", [code]); i++) code = `${base}${i}`;
    await bulkInsert(tx, "institutions", [{ id: iid, name, code, kind, board: board || (kind === "school" ? "CBSE" : "Autonomous"), default_language: "en", tutor_enabled: true, contact_email: email, contact_phone: phone || null }]);
    if (kind === "school") await tx.q("insert into branches (institution_id, name, city, kind) values ($1,$2,$3,'campus')", [iid, "Main campus", city]);
    await tx.q(
      "insert into users (institution_id, role, name, email, phone, password_hash) values ($1,'management',$2,$3,$4,$5)",
      [iid, admin, email, phone ? normalizePhone(phone) : null, hash],
    );
  });
  const r = await login(email, pw);
  if (!r.ok) return { error: r.error };
  redirect("/app/admin?welcome=1");
}
