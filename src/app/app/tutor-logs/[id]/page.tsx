import Link from "next/link";
import { notFound } from "next/navigation";
import { requireUser, db, visibleSectionIds } from "@/lib/auth";
import { Badge, Notice, PageHeader, fmtDate } from "@/components/ui";

export default async function TutorLog({ params }: { params: Promise<{ id: string }> }) {
  const u = await requireUser("teacher", "hod", "principal", "management");
  const { id } = await params;
  const data = await db(u, async (tx) => {
    const s = await tx.one<{ id: string; title: string; flagged: boolean; created_at: string; student: string; student_id: string; section_id: string }>(
      `select ts.id, ts.title, ts.flagged, ts.created_at, u.name as student, u.id as student_id, sp.section_id
       from tutor_sessions ts join users u on u.id = ts.student_id join student_profiles sp on sp.user_id = u.id where ts.id = $1`, [id]);
    if (!s || !(await visibleSectionIds(u, tx)).includes(s.section_id)) return null;
    const messages = await tx.q<{ id: string; role: string; content: string; flag_reason: string | null; created_at: string }>(
      "select id, role, content, flag_reason, created_at from tutor_messages where session_id = $1 order by created_at", [id]);
    return { s, messages };
  });
  if (!data) notFound();
  return (
    <>
      <PageHeader title={data.s.title} subtitle={<><Link className="text-brand-700 hover:underline" href={`/app/students/${data.s.student_id}`}>{data.s.student}</Link> · {fmtDate(data.s.created_at)} {data.s.flagged && <Badge tone="red">flagged</Badge>}</>} />
      {data.s.flagged && <div className="mb-4"><Notice tone="red">This conversation triggered a safety filter. Follow your school&apos;s safeguarding procedure and talk to the student and guardian if needed.</Notice></div>}
      <div className="card space-y-3 p-4">
        {data.messages.map((m) => (
          <div key={m.id} className={`flex ${m.role === "student" ? "justify-end" : "justify-start"}`}>
            <div className={`max-w-[80%] rounded-2xl px-4 py-2 text-sm ${m.role === "student" ? (m.flag_reason ? "bg-red-600 text-white" : "bg-brand-600 text-white") : "bg-slate-100"}`}>
              <div className="whitespace-pre-wrap">{m.content}</div>
              {m.flag_reason && <div className="mt-1 text-xs font-semibold uppercase">⚑ {m.flag_reason}</div>}
            </div>
          </div>
        ))}
      </div>
    </>
  );
}
