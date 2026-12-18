import Link from "next/link";
import { requireUser, db } from "@/lib/auth";
import { sectionSubjects, studentContext } from "@/lib/queries";
import { PageHeader, fmtDate } from "@/components/ui";
import { Chat } from "./chat";

export default async function Tutor({ searchParams }: { searchParams: Promise<{ session?: string }> }) {
  const u = await requireUser("student");
  const sp = await searchParams;
  const data = await db(u, async (tx) => {
    const ctx = await studentContext(tx, u.id);
    const subjects = ctx ? await sectionSubjects(tx, ctx.section_id) : [];
    const sessions = await tx.q<{ id: string; title: string; created_at: string; subject: string | null }>(
      "select ts.id, ts.title, ts.created_at, s.name as subject from tutor_sessions ts left join subjects s on s.id = ts.subject_id where ts.student_id = $1 order by ts.created_at desc limit 30", [u.id]);
    const active = sp.session ? sessions.find((s) => s.id === sp.session) : undefined;
    const messages = active
      ? await tx.q<{ id: string; role: "student" | "tutor"; content: string }>("select id, role, content from tutor_messages where session_id = $1 order by created_at", [active.id])
      : [];
    return { subjects, sessions, active, messages };
  });
  return (
    <>
      <PageHeader title="AI tutor: Guru" subtitle="Guru helps you think it through with hints and questions, not ready-made answers. Your teacher can see these chats." />
      <div className="grid gap-4 lg:grid-cols-4">
        <aside className="card p-3 lg:col-span-1">
          <Link href="/app/tutor" className="btn-primary mb-3 w-full">+ New chat</Link>
          <ul className="grid gap-0.5">
            {data.sessions.map((s) => (
              <li key={s.id}>
                <Link href={`/app/tutor?session=${s.id}`} className={`block rounded-md px-2 py-1.5 text-sm ${s.id === data.active?.id ? "bg-brand-50 text-brand-700" : "hover:bg-slate-50"}`}>
                  <div className="truncate font-medium">{s.title}</div>
                  <div className="text-xs text-slate-500">{s.subject ?? "General"} · {fmtDate(s.created_at)}</div>
                </Link>
              </li>
            ))}
          </ul>
        </aside>
        <div className="lg:col-span-3">
          <Chat key={`${data.active?.id ?? "new"}-${data.messages.length}`} sessionId={data.active?.id ?? null} subjects={data.subjects.map((s) => ({ id: s.id, name: s.name }))} initial={data.messages} />
        </div>
      </div>
    </>
  );
}
