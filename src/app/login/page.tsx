import Link from "next/link";
import { redirect } from "next/navigation";
import { getUser } from "@/lib/auth";
import { LoginForm } from "./form";
import { BrandPanel } from "@/components/auth-shell";
import { Logo } from "@/components/logo";

const DEMO = [
  { group: "School group (CBSE, 6 branches)", accounts: [
    ["Chairman / Head office", "md@ssv.demo"],
    ["Principal, Kukatpally", "principal@ssv.demo"],
    ["Maths teacher", "teacher@ssv.demo"],
    ["Student (Class 8A)", "student@ssv.demo"],
    ["Parent (Telugu)", "parent@ssv.demo"],
  ] },
  { group: "Engineering college (OBE / NBA)", accounts: [
    ["Dean, Academics", "dean@mmit.demo"],
    ["HOD, CSE", "hod@mmit.demo"],
    ["Faculty, Data Structures", "faculty@mmit.demo"],
    ["Student (CSE Sem 3)", "student@mmit.demo"],
  ] },
];

const showDemo = process.env.SHOW_DEMO_LOGINS ? process.env.SHOW_DEMO_LOGINS === "true" : process.env.NODE_ENV !== "production";

export default async function LoginPage() {
  if (await getUser()) redirect("/app");
  return (
    <main className="grid min-h-screen lg:grid-cols-[minmax(0,5fr)_minmax(0,6fr)]">
      <BrandPanel />
      <div className="flex flex-col justify-center px-6 py-10">
        <div className="mx-auto w-full max-w-md">
          <Link href="/" className="mb-8 inline-block lg:hidden"><Logo /></Link>
          <h1 className="text-3xl font-semibold text-slate-900">Welcome back</h1>
          <p className="mt-2 text-slate-600">Sign in with your email, username or mobile number.</p>
          <div className="card mt-6 p-6">
            <LoginForm />
            <div className="mt-4 flex justify-between text-sm">
              <Link href="/forgot-password" className="font-medium text-brand-700 hover:underline">Forgot password?</Link>
              <Link href="/signup" className="font-medium text-brand-700 hover:underline">Register your institution</Link>
            </div>
          </div>
          {showDemo && (
            <details className="mt-5 rounded-xl border border-dashed border-slate-300 bg-white/60 p-4" open>
              <summary className="cursor-pointer text-sm font-semibold text-slate-700">Try a demo account <span className="font-normal text-slate-500">· password <code className="rounded bg-slate-100 px-1">demo1234</code></span></summary>
              {DEMO.map((g) => (
                <div key={g.group} className="mt-3">
                  <div className="label">{g.group}</div>
                  <div className="grid gap-1.5 sm:grid-cols-2">
                    {g.accounts.map(([role, email]) => (
                      <LoginForm key={email} quick={{ role, email }} />
                    ))}
                  </div>
                </div>
              ))}
            </details>
          )}
        </div>
      </div>
    </main>
  );
}
