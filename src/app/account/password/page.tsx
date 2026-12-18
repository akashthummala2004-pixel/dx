import { requireUser, MIN_PASSWORD } from "@/lib/auth";
import { AuthShell } from "@/components/auth-shell";
import { ActionForm, Submit } from "@/components/form-bits";
import { changePassword } from "../actions";

export default async function ChangePassword() {
  const u = await requireUser();
  return (
    <AuthShell title={u.mustChangePassword ? "Set your own password" : "Change password"}
      subtitle={u.mustChangePassword ? `Welcome, ${u.name}. You signed in with a temporary password; choose a new one to continue.` : undefined}>
      <ActionForm action={changePassword} className="grid gap-3">
        {!u.mustChangePassword && (
          <div><label className="label" htmlFor="current">Current password</label><input id="current" name="current" type="password" required className="input" autoComplete="current-password" /></div>
        )}
        <div><label className="label" htmlFor="password">New password</label><input id="password" name="password" type="password" required minLength={MIN_PASSWORD} className="input" autoComplete="new-password" /></div>
        <div><label className="label" htmlFor="confirm">Repeat new password</label><input id="confirm" name="confirm" type="password" required className="input" autoComplete="new-password" /></div>
        <p className="text-xs text-slate-500">At least {MIN_PASSWORD} characters, with letters and numbers.</p>
        <Submit>Save password</Submit>
      </ActionForm>
    </AuthShell>
  );
}
