import Link from "next/link";
import { peekToken, MIN_PASSWORD } from "@/lib/auth";
import { AuthShell } from "@/components/auth-shell";
import { ActionForm, Submit } from "@/components/form-bits";
import { completeToken } from "../../account/actions";

export default async function Page({ params }: { params: Promise<{ token: string }> }) {
  const { token } = await params;
  const who = await peekToken(token, "invite");
  if (!who)
    return (
      <AuthShell title="Link expired" subtitle="This link has expired or was already used.">
        <Link href="/forgot-password" className="btn-primary w-full">Request a new link</Link>
      </AuthShell>
    );
  return (
    <AuthShell title="Welcome to Mind Masters" subtitle={<>{who.name}, set a password to activate your account.</>}>
      <ActionForm action={completeToken.bind(null, token, "invite")} className="grid gap-3">
        <div><label className="label" htmlFor="password">Password</label><input id="password" name="password" type="password" required minLength={MIN_PASSWORD} className="input" autoComplete="new-password" /></div>
        <div><label className="label" htmlFor="confirm">Repeat password</label><input id="confirm" name="confirm" type="password" required className="input" autoComplete="new-password" /></div>
        <p className="text-xs text-slate-500">At least {MIN_PASSWORD} characters, with letters and numbers.</p>
        <Submit>Save and sign in</Submit>
      </ActionForm>
    </AuthShell>
  );
}
