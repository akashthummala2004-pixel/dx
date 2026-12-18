import { requireUser, db } from "@/lib/auth";
import { teacherSections } from "@/lib/queries";
import { Card, Empty, PageHeader } from "@/components/ui";
import { ActionForm, Submit } from "@/components/form-bits";
import { createAssessment } from "../actions";

export default async function NewAssessment() {
  const u = await requireUser("teacher", "hod", "principal");
  const { sections, chapters, bank } = await db(u, async (tx) => {
    const sections = await teacherSections(u, tx);
    const subjectIds = [...new Set(sections.map((s) => s.subject_id))];
    const chapters = await tx.q<{ id: string; name: string; subject_id: string }>("select id, name, subject_id from topics where parent_id is null and subject_id = any($1::uuid[]) order by position", [subjectIds]);
    const bank = await tx.q<{ subject_id: string; n: number }>("select subject_id, count(*)::int as n from questions where status = 'approved' and subject_id = any($1::uuid[]) group by subject_id", [subjectIds]);
    return { sections, chapters, bank };
  });
  if (!sections.length) return <Empty title="You have no assigned sections." />;
  const subjects = [...new Map(sections.map((s) => [s.subject_id, s.subject])).entries()];
  const due = defaultDue();
  return (
    <>
      <PageHeader title="New assessment" subtitle="Pick a blueprint; questions are drawn from the approved bank to match it. You can review before publishing." />
      <Card>
        <ActionForm action={createAssessment} className="grid gap-4 md:grid-cols-2">
          <div className="md:col-span-2">
            <label className="label">Title</label>
            <input name="title" required className="input" placeholder="e.g. Weekly test: Squares & Square Roots" />
          </div>
          <div className="text-sm text-slate-600">
            <div className="label">Approved questions in bank</div>
            {subjects.map(([id, name]) => <div key={id}>{name}: <b>{bank.find((b) => b.subject_id === id)?.n ?? 0}</b></div>)}
          </div>
          <div>
            <label className="label">Chapters (optional; hold Ctrl to pick several)</label>
            <select name="chapters" multiple className="input h-28">
              {subjects.map(([id, name]) => (
                <optgroup key={id} label={name}>
                  {chapters.filter((c) => c.subject_id === id).map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
                </optgroup>
              ))}
            </select>
          </div>
          <div className="md:col-span-2">
            <label className="label">Sections (one assessment is created per section)</label>
            <div className="grid gap-1 sm:grid-cols-2 lg:grid-cols-3">
              {sections.map((s) => (
                <label key={s.id + s.subject_id} className="flex items-center gap-2 rounded-lg border border-slate-200 px-3 py-2 text-sm">
                  <input type="checkbox" name="sections" value={`${s.id}:${s.subject_id}`} /> {s.label} <span className="text-slate-500">· {s.subject}</span>
                </label>
              ))}
            </div>
          </div>
          <div className="grid grid-cols-3 gap-3 md:col-span-2">
            <div><label className="label">Questions</label><input name="count" type="number" min={3} max={50} defaultValue={10} className="input" /></div>
            <div><label className="label">Duration (min)</label><input name="duration" type="number" min={5} max={180} defaultValue={30} className="input" /></div>
            <div><label className="label">Due</label><input name="due" type="datetime-local" defaultValue={due} className="input" /></div>
          </div>
          <div className="md:col-span-2">
            <label className="label">Blueprint (Bloom distribution)</label>
            <div className="flex flex-wrap gap-4 text-sm">
              <label className="flex items-center gap-1.5"><input type="radio" name="blueprint" value="balanced" defaultChecked /> Balanced (30% recall · 40% apply · 30% HOTS)</label>
              <label className="flex items-center gap-1.5"><input type="radio" name="blueprint" value="foundational" /> Foundational</label>
              <label className="flex items-center gap-1.5"><input type="radio" name="blueprint" value="higher_order" /> Higher-order / competency</label>
            </div>
          </div>
          <div className="md:col-span-2"><Submit pending="Building…">Create draft</Submit></div>
        </ActionForm>
      </Card>
    </>
  );
}

function defaultDue() {
  return new Date(Date.now() + 3 * 86400000).toISOString().slice(0, 16);
}
