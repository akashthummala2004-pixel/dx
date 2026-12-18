import Link from "next/link";
import { requireUser, db, visibleSectionIds } from "@/lib/auth";
import { Badge, Card, Empty, PageHeader, fmtDate } from "@/components/ui";

export default async function TutorLogs({ searchParams }: { searchParams: Promise<{ flagged?: string }> }) {
  const u = await requireUser("teacher", "hod", "principal", "management");
  const { flagged } = await searchParams;
  const rows = await db(u, async (tx) => {
    const ids = await visibleSectionIds(u, tx);
    return tx.q<{ id: string; title: string; flagged: boolean; created_at: string; student: string; student_id: string; section: string; subject: string | null; messages: number }>(
      `select ts.id, ts.title, ts.flagged, ts.created_at, u.name as student, u.id as student_id, s.grade || ' ' || s.name as section, sub.name as subject,
              (select count(*) from tutor_messages m where m.session_id = ts.id)::int as messages
       from tutor_sessions ts join users u on u.id = ts.student_id join student_profiles sp on sp.user_id = u.id join sections s on s.id = sp.section_id
       left join subjects sub on sub.id = ts.subject_id
       where sp.section_id = any($1::uuid[]) and ($2::boolean is null or ts.flagged = $2)
       order by ts.flagged desc, ts.created_at desc limit 100`,
      [ids, flagged ? true : null],
    );
  });
  return (
    <>
      <PageHeader title="AI tutor logs" subtitle="Every student conversation with the AI tutor, for transparency and safeguarding. Flagged chats appear first."
        actions={<Link href={flagged ? "/app/tutor-logs" : "/app/tutor-logs?flagged=1"} className="btn-secondary">{flagged ? "Show all" : "Flagged only"}</Link>} />
      <Card>
        {rows.length === 0 ? <Empty title="No conversations yet" /> : (
          <table className="w-full">
            <thead><tr><th className="th">Conversation</th><th className="th">Student</th><th className="th">Subject</th><th className="th">Messages</th><th className="th">Date</th></tr></thead>
            <tbody className="divide-y divide-slate-100">
              {rows.map((r) => (
                <tr key={r.id} className={r.flagged ? "bg-red-50/60" : ""}>
                  <td className="td"><Link href={`/app/tutor-logs/${r.id}`} className="font-medium text-brand-700 hover:underline">{r.title}</Link> {r.flagged && <Badge tone="red">flagged</Badge>}</td>
                  <td className="td"><Link href={`/app/students/${r.student_id}`} className="hover:underline">{r.student}</Link> <span className="text-xs text-slate-500">{r.section}</span></td>
                  <td className="td">{r.subject ?? "–"}</td>
                  <td className="td tabular-nums">{r.messages}</td>
                  <td className="td whitespace-nowrap">{fmtDate(r.created_at)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </Card>
    </>
  );
}
