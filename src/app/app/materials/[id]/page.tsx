import Link from "next/link";
import { notFound } from "next/navigation";
import { requireUser, db } from "@/lib/auth";
import { aiProvider } from "@/lib/ai";
import { Card, Notice, PageHeader, fmtDate } from "@/components/ui";
import { ActionForm, Submit } from "@/components/form-bits";
import { generateFromMaterial } from "../actions";

export default async function MaterialPage({ params }: { params: Promise<{ id: string }> }) {
  const u = await requireUser("teacher", "hod", "principal");
  const { id } = await params;
  const data = await db(u, async (tx) => {
    const m = await tx.one<{ id: string; title: string; content: string; filename: string | null; page_count: number | null; subject_id: string; subject: string; grade: string; created_at: string }>(
      `select m.id, m.title, m.content, m.filename, m.page_count, m.subject_id, s.name as subject, s.grade, m.created_at
       from materials m join subjects s on s.id = m.subject_id where m.id = $1`, [id]);
    if (!m) return null;
    const chapters = await tx.q<{ id: string; name: string }>("select id, name from topics where subject_id = $1 and parent_id is null order by position", [m.subject_id]);
    const qn = await tx.one<{ n: number }>("select count(*)::int as n from questions where material_id = $1", [id]);
    return { m, chapters, qn: qn!.n };
  });
  if (!data) notFound();
  const { m, chapters, qn } = data;
  const ai = aiProvider();
  const words = m.content.split(/\s+/).length;
  return (
    <>
      <PageHeader title={m.title} subtitle={`${m.subject} · ${m.grade} · ${m.filename ?? "pasted text"}${m.page_count ? ` · ${m.page_count} pages` : ""} · ${words.toLocaleString()} words · ${fmtDate(m.created_at)}`}
        actions={qn > 0 ? <Link href={`/app/questions?material=${m.id}`} className="btn-secondary">View {qn} generated questions</Link> : undefined} />
      <div className="grid gap-4 lg:grid-cols-5">
        <Card title="2 · Generate questions" className="lg:col-span-2">
          {ai.name === "offline" && <div className="mb-3"><Notice tone="amber">Offline mode: a simple fill-in-the-blank generator runs. Set <code>GEMINI_API_KEY</code> for exam-quality, Bloom-tagged questions.</Notice></div>}
          <ActionForm action={generateFromMaterial.bind(null, m.id)} className="grid gap-3">
            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="label">How many</label>
                <input name="count" type="number" min={3} max={30} defaultValue={10} className="input" />
              </div>
              <div>
                <label className="label">Bloom mix</label>
                <select name="bloom" className="input" defaultValue="balanced">
                  <option value="balanced">Balanced</option>
                  <option value="foundational">Foundational (recall)</option>
                  <option value="higher_order">Higher-order (HOTS)</option>
                </select>
              </div>
            </div>
            <div>
              <label className="label">Question types</label>
              <div className="flex flex-wrap gap-3 text-sm">
                <label className="flex items-center gap-1.5"><input type="checkbox" name="types" value="mcq" defaultChecked /> MCQ</label>
                <label className="flex items-center gap-1.5"><input type="checkbox" name="types" value="true_false" defaultChecked /> True / False</label>
                <label className="flex items-center gap-1.5"><input type="checkbox" name="types" value="short" /> Short answer (AI-graded)</label>
              </div>
            </div>
            <div>
              <label className="label">Map to chapter</label>
              <select name="chapter" className="input" defaultValue="">
                <option value="">Auto-detect across all chapters</option>
                {chapters.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
              </select>
            </div>
            <Submit pending="Generating… (≈10–30 s)">Generate draft questions</Submit>
            <p className="text-xs text-slate-500">Questions land in the bank as <b>drafts</b>. You review, edit and approve before anything reaches students.</p>
          </ActionForm>
        </Card>
        <Card title="Extracted text" className="lg:col-span-3">
          <pre className="max-h-[32rem] overflow-auto whitespace-pre-wrap rounded-lg bg-slate-50 p-3 font-sans text-sm text-slate-700">{m.content.slice(0, 8000)}{m.content.length > 8000 && "\n\n… (truncated preview)"}</pre>
        </Card>
      </div>
    </>
  );
}
