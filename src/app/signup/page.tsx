import Link from "next/link";
import { AuthShell } from "@/components/auth-shell";
import { ActionForm, Submit } from "@/components/form-bits";
import { registerInstitution } from "../account/actions";

export const dynamic = "force-dynamic"; // ALLOW_SIGNUP is read at request time

export default function Signup() {
  if (process.env.ALLOW_SIGNUP === "false")
    return <AuthShell title="Registrations closed" subtitle="Contact Mind Masters AI Solutions to onboard your institution."><Link href="/login" className="btn-primary w-full">Sign in</Link></AuthShell>;
  return (
    <AuthShell wide title="Register your institution" subtitle="Create your school or college workspace. You'll be its administrator and can add branches, staff and students next.">
      <ActionForm action={registerInstitution} className="grid gap-3 sm:grid-cols-2">
        <div className="sm:col-span-2"><label className="label">Institution name</label><input name="institution" required className="input" /></div>
        <div><label className="label">Type</label>
          <select name="kind" className="input"><option value="school">School / school group</option><option value="college">College / university</option></select></div>
        <div><label className="label">Board / affiliation</label><input name="board" className="input" placeholder="CBSE, ICSE, State Board, JNTUH…" /></div>
        <div className="sm:col-span-2"><label className="label">City</label><input name="city" required className="input" /></div>
        <div><label className="label">Your name</label><input name="name" required className="input" /></div>
        <div><label className="label">Mobile</label><input name="phone" type="tel" className="input" placeholder="98xxxxxxxx" /></div>
        <div><label className="label">Work email (your login)</label><input name="email" type="email" required className="input" autoComplete="username" /></div>
        <div><label className="label">Password</label><input name="password" type="password" required minLength={8} className="input" autoComplete="new-password" /></div>
        <div className="sm:col-span-2"><Submit pending="Creating workspace…">Create workspace</Submit></div>
        <p className="text-sm text-slate-600 sm:col-span-2">Already registered? <Link className="text-brand-700" href="/login">Sign in</Link></p>
      </ActionForm>
    </AuthShell>
  );
}
