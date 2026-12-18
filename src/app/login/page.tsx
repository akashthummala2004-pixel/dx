import Link from "next/link";
import { redirect } from "next/navigation";
import { getUser } from "@/lib/auth";
import { LoginForm } from "./form";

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
    <main className={`mx-auto grid min-h-screen items-center gap-10 px-6 py-10 ${showDemo ? "max-w-5xl md:grid-cols-2" : "max-w-md"}`}>
      <div>
        <Link href="/" className="text-sm font-semibold text-brand-700">← Mind Masters</Link>
        <h1 className="mt-3 text-3xl font-bold tracking-tight">Sign in</h1>
        <p className="mt-1 text-slate-600">One platform for teachers, leaders, students and parents.</p>
        <div className="card mt-6 p-5">
          <LoginForm />
          <div className="mt-4 flex justify-between text-sm">
            <Link href="/forgot-password" className="text-brand-700">Forgot password?</Link>
            <Link href="/signup" className="text-brand-700">Register your institution</Link>
          </div>
        </div>
      </div>
      {showDemo && <div className="card p-5">
        <h2 className="font-semibold">Demo accounts</h2>
        <p className="mb-3 text-sm text-slate-600">Click to fill. Password for all: <code className="rounded bg-slate-100 px-1">demo1234</code></p>
        {DEMO.map((g) => (
          <div key={g.group} className="mb-4">
            <div className="label">{g.group}</div>
            <div className="grid gap-1.5">
              {g.accounts.map(([role, email]) => (
                <LoginForm key={email} quick={{ role, email }} />
              ))}
            </div>
          </div>
        ))}
      </div>}
    </main>
  );
}
