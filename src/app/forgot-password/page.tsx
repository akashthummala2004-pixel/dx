import Link from "next/link";
import { AuthShell } from "@/components/auth-shell";
import { ActionForm, Submit } from "@/components/form-bits";
import { requestReset } from "../account/actions";

export default function ForgotPassword() {
  return (
    <AuthShell title="Forgot password" subtitle="We'll email a reset link to the address on your account.">
      <ActionForm action={requestReset} className="grid gap-3">
        <div><label className="label" htmlFor="identifier">Email, username or mobile</label><input id="identifier" name="identifier" required className="input" /></div>
        <Submit pending="Sending…">Send reset link</Submit>
        <Link href="/login" className="text-center text-sm text-brand-700">Back to sign in</Link>
      </ActionForm>
    </AuthShell>
  );
}
