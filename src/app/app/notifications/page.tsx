import { requireUser, db } from "@/lib/auth";
import { LANGUAGES } from "@/lib/ai";
import { Badge, Card, Empty, Markdown, Notice, PageHeader, fmtDate } from "@/components/ui";

export default async function Notifications({ searchParams }: { searchParams: Promise<{ channel?: string }> }) {
  const u = await requireUser();
  const { channel } = await searchParams;
  const own = u.role === "parent" || u.role === "student" || u.role === "teacher";
  const rows = await db(u, (tx) =>
    tx.q<{ id: string; channel: string; language: string; subject: string | null; body: string; status: string; error: string | null; created_at: string; recipient: string; phone: string | null }>(
      `select n.id, n.channel, n.language, n.subject, n.body, n.status, n.error, n.created_at, u.name as recipient, u.phone
       from notifications n join users u on u.id = n.recipient_id
       where ($1::uuid is null or n.recipient_id = $1) and ($2::text is null or n.channel = $2)
         and ($3::uuid is null or u.branch_id = $3)
       order by n.created_at desc limit 200`,
      [own ? u.id : null, channel ?? null, u.role === "principal" || u.role === "hod" ? u.branchId : null],
    ),
  );
  const simulated = rows.some((r) => r.status === "simulated");
  return (
    <>
      <PageHeader title={own ? "Messages" : "Notification outbox"} subtitle={own ? undefined : "Every WhatsApp, email and in-app message the platform sent, with delivery status."} />
      {!own && simulated && <div className="mb-4"><Notice tone="amber">Some messages are <b>simulated</b> because no WhatsApp/email provider key is set. Add <code>WASENDER_API_KEY</code> / <code>RESEND_API_KEY</code> to deliver for real.</Notice></div>}
      {!own && (
        <div className="no-print mb-4 flex gap-2 text-sm">
          {[undefined, "whatsapp", "email", "app"].map((c) => (
            <a key={c ?? "all"} href={c ? `/app/notifications?channel=${c}` : "/app/notifications"} className={`rounded-full px-3 py-1 ${channel === c ? "bg-slate-800 text-white" : "bg-white ring-1 ring-slate-300"}`}>{c ?? "all"}</a>
          ))}
        </div>
      )}
      {rows.length === 0 ? <Empty title="No messages yet" /> : (
        <div className="grid gap-3">
          {rows.map((n) => (
            <Card key={n.id}>
              <div className="mb-1 flex flex-wrap items-center gap-2 text-xs text-slate-500">
                <Badge tone={n.channel === "whatsapp" ? "green" : n.channel === "email" ? "blue" : "slate"}>{n.channel}</Badge>
                {n.language !== "en" && <Badge tone="purple">{LANGUAGES[n.language] ?? n.language} + English</Badge>}
                {!own && <span>to <b className="text-slate-700">{n.recipient}</b> {n.phone}</span>}
                <span>{fmtDate(n.created_at)} {new Date(n.created_at).toLocaleTimeString("en-IN", { hour: "2-digit", minute: "2-digit" })}</span>
                {!own && <Badge tone={n.status === "sent" ? "green" : n.status === "failed" ? "red" : "amber"}>{n.status}</Badge>}
                {n.error && <span className="text-red-600">{n.error}</span>}
              </div>
              {n.subject && <div className="font-medium">{n.subject}</div>}
              <div className="text-sm"><Markdown text={n.body} /></div>
            </Card>
          ))}
        </div>
      )}
    </>
  );
}
