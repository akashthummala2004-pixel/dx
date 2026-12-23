import { requireUser, db } from "@/lib/auth";
import { aiProvider, LANGUAGES } from "@/lib/ai";
import { driverKind } from "@/lib/db";
import { Badge, Card, PageHeader, fmtDate } from "@/components/ui";
import { Submit } from "@/components/form-bits";
import Link from "next/link";
import { saveLanguage } from "./actions";

export default async function Settings() {
  const u = await requireUser();
  const ai = aiProvider();
  const dbKind = await driverKind();
  const { inst, auditRows } = await db(u, async (tx) => ({
    inst: await tx.one<{ name: string; tutor_enabled: boolean; default_language: string }>("select name, tutor_enabled, default_language from institutions where id = $1", [u.institutionId]),
    auditRows: u.role === "management" || u.role === "principal"
      ? await tx.q<{ id: number; action: string; at: string; who: string | null }>("select a.id, a.action, a.at, u.name as who from audit_log a left join users u on u.id = a.user_id order by a.at desc limit 15")
      : [],
  }));
  return (
    <>
      <PageHeader title="Settings" />
      <div className="grid gap-4 lg:grid-cols-2">
        <Card title="My language">
          <form action={saveLanguage} className="flex items-end gap-2">
            <div className="flex-1">
              <label className="label">Messages and summaries will arrive in</label>
              <select name="lang" defaultValue={u.lang} className="input">{Object.entries(LANGUAGES).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</select>
            </div>
            <Submit>Save</Submit>
          </form>
        </Card>
        <Card title="Account">
          <p className="mb-3 text-sm text-slate-600">Signed in as <b>{u.email}</b>{inst ? ` at ${inst.name}` : ""}.</p>
          <Link href="/account/password" className="btn-secondary">Change password</Link>
          {u.role === "management" && <Link href="/app/admin/institution" className="btn-ghost ml-2">Institution settings</Link>}
        </Card>
        <Card title="Data protection & AI safety">
          <ul className="grid gap-2 text-sm">
            <li className="flex gap-2"><Badge tone="green">on</Badge> <span><b>Tenant isolation in the database.</b> Postgres row-level security scopes every query to your institution; students only see their own records and parents only their children&apos;s.</span></li>
            <li className="flex gap-2"><Badge tone="green">on</Badge> <span><b>PII redaction.</b> Phone numbers, emails and Aadhaar-like numbers are removed before any text reaches an AI model.</span></li>
            <li className="flex gap-2"><Badge tone="green">on</Badge> <span><b>Content filters.</b> Self-harm, violence, sexual and drug content is blocked; staff are alerted and the chat is flagged.</span></li>
            <li className="flex gap-2"><Badge tone="green">on</Badge> <span><b>Teacher-visible tutor logs.</b> Every AI tutor conversation is stored and reviewable.</span></li>
            <li className="flex gap-2"><Badge tone="green">on</Badge> <span><b>No training on your data.</b> {ai.name === "openrouter" ? "Gemini Flash through OpenRouter, restricted to zero-data-retention endpoints: prompts are not stored or used for training." : ai.name === "gemini" ? "Google Gemini (paid API tier): inputs are not used to improve Google\u2019s products." : ai.name === "groq" ? "Groq API inputs are not used for model training." : ai.name === "ollama" ? "Models run on your own server (Ollama); data never leaves it." : "No AI provider connected; all processing is local."}</span></li>
            <li className="flex gap-2"><Badge tone="green">on</Badge> <span><b>Audit log</b> of sensitive actions (uploads, approvals, messages, payments).</span></li>
          </ul>
          <div className="mt-3 text-xs text-slate-500">Database: {dbKind === "pglite" ? "embedded Postgres (local)" : "Postgres / Supabase"} · AI: {ai.name} ({ai.model})</div>
        </Card>
        {auditRows.length > 0 && (
          <Card title="Recent audit log">
            <ul className="grid gap-1 text-sm">
              {auditRows.map((a) => <li key={a.id} className="flex justify-between gap-2"><span><code className="text-xs">{a.action}</code> · {a.who}</span><span className="text-xs text-slate-500">{fmtDate(a.at)}</span></li>)}
            </ul>
          </Card>
        )}
      </div>
    </>
  );
}
