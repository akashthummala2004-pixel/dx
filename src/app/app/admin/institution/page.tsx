import { requireUser, db, appUrl } from "@/lib/auth";
import { LANGUAGES } from "@/lib/ai";
import { Card, Notice, PageHeader } from "@/components/ui";
import { AdminForm } from "@/components/admin-form";
import { Submit } from "@/components/form-bits";
import { AdminTabs } from "../tabs";
import { savePaymentSettings, saveInstitutionProfile, saveCheckinSettings } from "../actions";
import { UseMyLocation } from "./geo-button";

export default async function Institution() {
  const u = await requireUser("management");
  const [i, branches] = await db(u, (tx) => Promise.all([
    tx.one<{ self_checkin: boolean;  name: string; code: string; board: string | null; address: string | null; contact_phone: string | null; contact_email: string | null; tutor_enabled: boolean; default_language: string; razorpay_key_id: string | null; has_secret: boolean; has_webhook: boolean }>(
      `select self_checkin, name, code, board, address, contact_phone, contact_email, tutor_enabled, default_language, razorpay_key_id,
              razorpay_key_secret_enc is not null as has_secret, razorpay_webhook_secret_enc is not null as has_webhook
       from institutions where id = $1`, [u.institutionId]),
    tx.q<{ id: string; name: string; geo_lat: number | null; geo_lng: number | null; geo_radius_m: number }>("select id, name, geo_lat, geo_lng, geo_radius_m from branches order by name"),
  ]));
  if (!i) return null;
  return (
    <>
      <PageHeader title="Administration" subtitle="Institution profile, AI tutor policy and online fee collection" />
      <AdminTabs u={u} active="institution" />
      <div className="grid gap-4 lg:grid-cols-2">
        <Card title="Profile">
          <AdminForm action={saveInstitutionProfile} className="grid gap-2">
            <label className="label">Name</label><input name="name" defaultValue={i.name} className="input" required />
            <label className="label">Board / affiliation</label><input name="board" defaultValue={i.board ?? ""} className="input" />
            <label className="label">Address</label><textarea name="address" defaultValue={i.address ?? ""} rows={2} className="input" />
            <div className="grid grid-cols-2 gap-2">
              <div><label className="label">Office phone</label><input name="contact_phone" defaultValue={i.contact_phone ?? ""} className="input" /></div>
              <div><label className="label">Office email</label><input name="contact_email" defaultValue={i.contact_email ?? ""} className="input" /></div>
            </div>
            <label className="label">Default language for new parents</label>
            <select name="default_language" defaultValue={i.default_language} className="input">{Object.entries(LANGUAGES).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</select>
            <label className="mt-1 flex items-center gap-2 text-sm"><input type="checkbox" name="tutor_enabled" defaultChecked={i.tutor_enabled} /> Students may use the AI tutor</label>
            <p className="text-xs text-slate-500">Institution code: <code>{i.code}</code> (prefix of student usernames)</p>
            <div><Submit>Save</Submit></div>
          </AdminForm>
        </Card>
        <Card title="Online fee payments (Razorpay)">
          <div className="mb-3">
            {i.razorpay_key_id && i.has_secret
              ? <Notice tone="green">Connected ({i.razorpay_key_id.startsWith("rzp_live_") ? "live" : "test"} mode). Parents see a <b>Pay now</b> button on due invoices.</Notice>
              : <Notice tone="amber">Not connected. Parents can see dues but can&apos;t pay online until you add your Razorpay keys.</Notice>}
          </div>
          <AdminForm action={savePaymentSettings} className="grid gap-2">
            <label className="label">Key ID</label><input name="razorpay_key_id" defaultValue={i.razorpay_key_id ?? ""} className="input font-mono" placeholder="rzp_live_…" />
            <label className="label">Key secret {i.has_secret && <span className="normal-case text-emerald-700">(saved; leave blank to keep)</span>}</label>
            <input name="razorpay_key_secret" type="password" className="input font-mono" autoComplete="off" />
            <label className="label">Webhook secret {i.has_webhook && <span className="normal-case text-emerald-700">(saved; leave blank to keep)</span>}</label>
            <input name="razorpay_webhook_secret" type="password" className="input font-mono" autoComplete="off" />
            <p className="text-xs text-slate-500">
              In the Razorpay dashboard → Settings → Webhooks, add <code className="break-all">{appUrl()}/api/payments/razorpay/webhook/{u.institutionId}</code> for the <code>payment.captured</code> event using the same webhook secret. Money settles directly into your institution&apos;s Razorpay account. Secrets are stored encrypted.
            </p>
            <div><Submit>Save payment settings</Submit></div>
          </AdminForm>
        </Card>
        <Card title="Class self check-in (selfie + QR)" className="lg:col-span-2">
          <AdminForm action={saveCheckinSettings} className="grid gap-3">
            <label className="flex items-start gap-2 text-sm"><input type="checkbox" name="self_checkin" defaultChecked={i.self_checkin} className="mt-1" />
              <span><b>Students mark their own attendance.</b> The lecturer shows a rotating QR code on the projector; each student takes a selfie and scans it. Attendance is recorded per subject as Theory (TR), Practical (PR) or Tutorial (TU). Best for colleges and universities; schools usually leave this off.</span></label>
            <div>
              <div className="label">Campus location (optional)</div>
              <p className="mb-2 text-xs text-slate-500">If set, check-ins from farther than the radius go to the lecturer for review instead of being marked present. Indoors, phone GPS can be off by 20–100 m, so cover the whole building. Leave blank to record location without checking it.</p>
              <div className="grid gap-2">
                {branches.map((b) => (
                  <div key={b.id} className="grid items-end gap-2 rounded-lg bg-slate-50 p-2 ring-1 ring-slate-200 sm:grid-cols-[1fr_8rem_8rem_6rem_auto]">
                    <div className="text-sm font-medium">{b.name}</div>
                    <label className="grid gap-0.5 text-xs">Latitude<input name={`lat_${b.id}`} defaultValue={b.geo_lat ?? ""} className="input" inputMode="decimal" placeholder="17.4486" /></label>
                    <label className="grid gap-0.5 text-xs">Longitude<input name={`lng_${b.id}`} defaultValue={b.geo_lng ?? ""} className="input" inputMode="decimal" placeholder="78.3908" /></label>
                    <label className="grid gap-0.5 text-xs">Radius (m)<input name={`radius_${b.id}`} defaultValue={b.geo_radius_m} className="input" type="number" min={30} max={5000} /></label>
                    <UseMyLocation latName={`lat_${b.id}`} lngName={`lng_${b.id}`} />
                  </div>
                ))}
              </div>
            </div>
            <div><Submit>Save check-in settings</Submit></div>
          </AdminForm>
        </Card>
      </div>
    </>
  );
}
