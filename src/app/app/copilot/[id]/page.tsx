import Link from "next/link";
import { notFound } from "next/navigation";
import { requireUser, db } from "@/lib/auth";
import { Markdown, PageHeader, fmtDate } from "@/components/ui";
import { ActionButton } from "@/components/action-button";
import { Submit } from "@/components/form-bits";
import { PrintButton } from "@/components/print-button";
import { translateDoc, updateDoc } from "../actions";

export default async function Doc({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<{ edit?: string }> }) {
  const u = await requireUser("teacher", "hod", "principal");
  const { id } = await params;
  const { edit } = await searchParams;
  const doc = await db(u, (tx) => tx.one<{ id: string; title: string; content: string; language: string; created_at: string }>(
    "select id, title, content, language, created_at from copilot_docs where id = $1 and author_id = $2", [id, u.id]));
  if (!doc) notFound();
  return (
    <>
      <PageHeader title={doc.title} subtitle={`Created ${fmtDate(doc.created_at)} · edit freely before you print or share`}
        actions={<>
          <Link href="/app/copilot" className="btn-ghost">← Co-Pilot</Link>
          <Link href={edit ? `/app/copilot/${id}` : `/app/copilot/${id}?edit=1`} className="btn-secondary">{edit ? "Preview" : "Edit"}</Link>
          {doc.language === "en" && <ActionButton action={translateDoc.bind(null, id, "te")} pending="Translating…">Telugu copy</ActionButton>}
          {doc.language === "en" && <ActionButton action={translateDoc.bind(null, id, "hi")} pending="Translating…">Hindi copy</ActionButton>}
          <PrintButton />
        </>} />
      <div className="card p-6 md:p-10">
        {edit ? (
          <form action={updateDoc.bind(null, id)} className="grid gap-3">
            <textarea name="content" defaultValue={doc.content} rows={30} className="input font-mono text-sm" />
            <div><Submit>Save</Submit></div>
          </form>
        ) : <Markdown text={doc.content} />}
      </div>
    </>
  );
}
