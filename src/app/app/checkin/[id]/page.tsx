import Link from "next/link";
import { notFound } from "next/navigation";
import { requireUser, db } from "@/lib/auth";
import { manageableSession, SESSION_KINDS, type SessionKind } from "@/lib/checkin";
import { PageHeader } from "@/components/ui";
import { LiveSession } from "./live";

export default async function SessionPage({ params }: { params: Promise<{ id: string }> }) {
  const u = await requireUser("teacher", "hod", "principal", "management");
  const { id } = await params;
  const d = await db(u, async (tx) => {
    const s = await manageableSession(u, tx, id);
    if (!s) return null;
    const [meta, roster] = await Promise.all([
      tx.one<{ subject: string; section: string; kind: SessionKind; teacher: string; room: string | null; started_at: string }>(
        `select sub.name as subject, sec.grade || ' ' || sec.name as section, s.kind, t.name as teacher, s.room, s.started_at
         from class_sessions s join subjects sub on sub.id = s.subject_id join sections sec on sec.id = s.section_id join users t on t.id = s.teacher_id where s.id = $1`, [id]),
      tx.q<{ id: string; name: string; roll_no: string | null }>(
        "select u.id, u.name, sp.roll_no from student_profiles sp join users u on u.id = sp.user_id where sp.section_id = $1 order by sp.roll_no nulls last, u.name", [s.section_id]),
    ]);
    return { meta: meta!, roster };
  });
  if (!d) notFound();
  const k = SESSION_KINDS[d.meta.kind];
  const when = new Date(d.meta.started_at).toLocaleString("en-IN", { weekday: "short", day: "numeric", month: "short", hour: "numeric", minute: "2-digit", timeZone: "Asia/Kolkata" });
  return (
    <>
      <PageHeader title={`${d.meta.subject} · ${k.short} ${k.label}`} subtitle={`${d.meta.section} · ${d.meta.teacher}${d.meta.room ? ` · ${d.meta.room}` : ""} · ${when}`}
        actions={<Link href="/app/checkin" className="btn-ghost">← All classes</Link>} />
      <LiveSession id={id} title={`${d.meta.subject} · ${d.meta.section}`} kind={`${k.short} · ${k.label}`} roster={d.roster} />
    </>
  );
}
