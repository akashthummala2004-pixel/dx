import Link from "next/link";
import { requireUser, db } from "@/lib/auth";
import { authorSubjects } from "@/lib/queries";
import { Card, Empty, PageHeader, fmtDate } from "@/components/ui";
import { ActionForm, Submit } from "@/components/form-bits";
import { uploadMaterial } from "./actions";

export default async function Materials() {
  const u = await requireUser("teacher", "hod", "principal");
  const { subjects, materials } = await db(u, async (tx) => ({
    subjects: await authorSubjects(u, tx),
    materials: await tx.q<{ id: string; title: string; filename: string | null; page_count: number | null; subject: string; created_at: string; questions: number; author: string }>(
      `select m.id, m.title, m.filename, m.page_count, s.name as subject, m.created_at, u.name as author,
              (select count(*) from questions q where q.material_id = m.id)::int as questions
       from materials m join subjects s on s.id = m.subject_id join users u on u.id = m.uploaded_by
       order by m.created_at desc limit 50`,
    ),
  }));
  return (
    <>
      <PageHeader title="PDF → Interactive assessment" subtitle="Upload a textbook chapter, worksheet or notes. The engine reads it and drafts board-aligned questions tagged by Bloom's level, sub-topic and CO." />
      <div className="grid gap-4 lg:grid-cols-5">
        <Card title="1 · Upload material" className="lg:col-span-2">
          <ActionForm action={uploadMaterial} className="grid gap-3">
            <div>
              <label className="label">Subject</label>
              <select name="subject_id" className="input" required>
                {subjects.map((s) => <option key={s.id} value={s.id}>{s.name} · {s.grade}</option>)}
              </select>
            </div>
            <div>
              <label className="label">Title</label>
              <input name="title" className="input" placeholder="e.g. Ch 6: Squares and Square Roots" />
            </div>
            <div>
              <label className="label">PDF, photo of a page, or .txt (up to 25 MB)</label>
              <input name="file" type="file" accept="application/pdf,.pdf,.txt,image/jpeg,image/png,image/webp" className="input file:mr-3 file:rounded file:border-0 file:bg-brand-50 file:px-2 file:py-1 file:text-brand-700" />
            </div>
            <div>
              <label className="label">…or paste text</label>
              <textarea name="text" rows={5} className="input" placeholder="Paste chapter text, notes or a worksheet here" />
            </div>
            <label className="flex items-start gap-2 text-sm"><input type="checkbox" name="diagrams" className="mt-1" /> <span>Read diagrams with AI vision <span className="block text-xs text-slate-500">Slower; describes figures so questions can be asked about them. Scanned pages are always read with vision when AI is connected.</span></span></label>
            <Submit pending="Reading…">Upload & extract</Submit>
          </ActionForm>
        </Card>
        <Card title="Your library" className="lg:col-span-3">
          {materials.length === 0 ? <Empty title="No materials yet">Upload your first chapter to generate a quiz in under a minute.</Empty> : (
            <table className="w-full">
              <thead><tr><th className="th">Material</th><th className="th">Subject</th><th className="th">Questions</th><th className="th">Added</th></tr></thead>
              <tbody className="divide-y divide-slate-100">
                {materials.map((m) => (
                  <tr key={m.id}>
                    <td className="td"><Link className="font-medium text-brand-700 hover:underline" href={`/app/materials/${m.id}`}>{m.title}</Link>
                      <div className="text-xs text-slate-500">{m.filename ?? "pasted text"}{m.page_count ? ` · ${m.page_count} pages` : ""} · {m.author}</div></td>
                    <td className="td">{m.subject}</td>
                    <td className="td tabular-nums">{m.questions}</td>
                    <td className="td whitespace-nowrap">{fmtDate(m.created_at)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </Card>
      </div>
    </>
  );
}
