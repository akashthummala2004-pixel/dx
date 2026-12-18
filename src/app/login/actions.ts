"use server";

import { headers } from "next/headers";
import { redirect } from "next/navigation";
import { login, logout } from "@/lib/auth";

export async function loginAction(_: unknown, form: FormData) {
  const h = await headers();
  const ip = h.get("x-forwarded-for")?.split(",")[0]?.trim() ?? h.get("x-real-ip") ?? undefined;
  const r = await login(String(form.get("email") ?? ""), String(form.get("password") ?? ""), ip);
  if (!r.ok) return { error: r.error };
  redirect(r.user.mustChangePassword ? "/account/password" : "/app");
}

export async function logoutAction() {
  await logout();
  redirect("/login");
}
