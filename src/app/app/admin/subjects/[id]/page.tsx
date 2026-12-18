import Link from "next/link";
import { notFound } from "next/navigation";
import { requireUser, db } from "@/lib/auth";
import { Card, Notice, PageHeader } from "@/components/ui";
import { AdminButton, AdminForm } from "@/components/admin-form";
import { Submit } from "@/components/form-bits";
import { AdminTabs } from "../../tabs";
import { deleteOutcome, deleteTopic, importSyllabus, saveCoPoMatrix, saveOutcome, saveSubject, saveTopic } from "../../actions";

export default async function SubjectSyllabus({ params }: { params: Promise<{ id: string }> }) {
  const u = await requireUser("management", "principal", "hod");
  const { id } = await params;
  const data = await db(u, async (tx) => {
    const s = await tx.one<{ id: string; name: string; code: string | null; grade: string }>("select id, name, code, grade from subjects where id = $1", [id]);
    if (!s) return null;
    const topics = await tx.q<{ id: string; parent_id: string | null; name: string; position: number; questions: number }>(
      `select t.id, t.parent_id, t.name, t.position, (select count(*) from questions q where q.topic_id = t.id)::int as questions
       from topics t where t.subject_id = $1 order by t.position, t.name`, [id]);
    const cos = await tx.q<{ id: string; code: string; description: string }>("select id, code, description from course_outcomes where subject_id = $1 order by code", [id]);
    const pos = await tx.q<{ id: string; code: string; description: string }>("select id, code, description from program_outcomes order by length(code), code");
    const map = await tx.q<{ co_id: string; po_id: string; level: number }>("select co_id, po_id, level from co_po_map where co_id = any($1::uuid[])", [cos.map((c) => c.id)]);
    return { s, topics, cos, pos, map };
  });
  if (!data) notFound();
  const { s, topics, cos, pos, map } = data;
  const chapters = topics.filter((t) => !t.parent_id);
  const path = `/app/admin/subjects/${id}`;
  return (
    <>
      <PageHeader title={`${s.name}${s.code ? ` (${s.code})` : ""}`} subtitle={<><Link href="/app/admin/subjects" className="text-brand-700">Subjects</Link> › {s.grade}</>} />
      <AdminTabs u={u} active="subjects" />
      <div className="grid gap-4 lg:grid-cols-3">
        <div className="grid content-start gap-4 lg:col-span-2">
          <Card title={`Syllabus: ${chapters.length} chapters`}>
            {chapters.length === 0 && <Notice tone="amber">No syllabus yet. Paste it on the right; it only takes a minute.</Notice>}
            <ol className="grid gap-3">
              {chapters.map((c, i) => (
                <li key={c.id} className="rounded-lg border border-slate-200 p-3">
                  <div className="flex items-center gap-2">
                    <span className="text-sm font-semibold text-slate-500">{i + 1}.</span>
                    <AdminForm action={saveTopic} className="flex flex-1 gap-2">
                      <input type="hidden" name="id" value={c.id} /><input type="hidden" name="subject_id" value={id} />
                      <input name="name" defaultValue={c.name} className="input !py-1 font-semibold" />
                      <input name="position" type="number" defaultValue={c.position} className="input !w-16 !py-1" title="Order" />
                      <Submit className="btn-ghost !py-1 text-xs">Save</Submit>
                    </AdminForm>
                    <AdminButton action={deleteTopic.bind(null, c.id, id)} confirm={`Delete chapter "${c.name}" and its sub-topics? Questions keep existing but lose their tag.`}>Delete</AdminButton>
                  </div>
                  <ul className="mt-2 grid gap-1 pl-6">
                    {topics.filter((t) => t.parent_id === c.id).map((t) => (
                      <li key={t.id} className="flex items-center gap-2">
                        <AdminForm action={saveTopic} className="flex flex-1 gap-2">
                          <input type="hidden" name="id" value={t.id} /><input type="hidden" name="subject_id" value={id} />
                          <input name="name" defaultValue={t.name} className="input !py-1 text-sm" />
                          <input name="position" type="number" defaultValue={t.position} className="input !w-16 !py-1" title="Order" />
                          <Submit className="btn-ghost !py-1 text-xs">Save</Submit>
                        </AdminForm>
                        <span className="w-20 text-right text-xs text-slate-500">{t.questions} Qs</span>
                        <AdminButton action={deleteTopic.bind(null, t.id, id)} confirm={`Delete "${t.name}"?`}>✕</AdminButton>
                      </li>
                    ))}
                    <li>
                      <AdminForm action={saveTopic} className="flex gap-2" resetOnSuccess>
                        <input type="hidden" name="subject_id" value={id} /><input type="hidden" name="parent_id" value={c.id} />
                        <input name="name" className="input !py-1 text-sm" placeholder="+ add sub-topic" required />
                        <Submit className="btn-secondary !py-1 text-xs">Add</Submit>
                      </AdminForm>
                    </li>
                  </ul>
                </li>
              ))}
            </ol>
            <AdminForm action={saveTopic} className="mt-3 flex gap-2" resetOnSuccess>
              <input type="hidden" name="subject_id" value={id} />
              <input name="name" className="input" placeholder="+ add chapter / unit" required />
              <Submit className="btn-secondary">Add chapter</Submit>
            </AdminForm>
          </Card>
          {u.institutionKind === "college" && (
            <Card title="Course outcomes & CO-PO mapping">
              <ul className="mb-3 grid gap-1 text-sm">
                {cos.map((c) => (
                  <li key={c.id} className="flex items-start gap-2"><b className="w-12 shrink-0">{c.code}</b><span className="flex-1">{c.description}</span>
                    <AdminButton action={deleteOutcome.bind(null, "co", c.id, path)} confirm={`Delete ${c.code}?`}>✕</AdminButton></li>
                ))}
              </ul>
              <AdminForm action={saveOutcome} className="mb-4 flex gap-2" resetOnSuccess>
                <input type="hidden" name="subject_id" value={id} />
                <input name="code" className="input !w-24" placeholder={`CO${cos.length + 1}`} required />
                <input name="description" className="input" placeholder="Students will be able to…" required />
                <Submit className="btn-secondary">Add CO</Submit>
              </AdminForm>
              {cos.length > 0 && pos.length > 0 ? (
                <AdminForm action={saveCoPoMatrix.bind(null, id)}>
                  <div className="overflow-x-auto">
                    <table className="text-center text-sm">
                      <thead><tr><th className="th">CO \ PO</th>{pos.map((p) => <th key={p.id} className="th text-center" title={p.description}>{p.code}</th>)}</tr></thead>
                      <tbody>
                        {cos.map((c) => (
                          <tr key={c.id}>
                            <td className="td font-semibold">{c.code}</td>
                            {pos.map((p) => (
                              <td key={p.id} className="p-1">
                                <select name={`m_${c.id}_${p.id}`} defaultValue={map.find((m) => m.co_id === c.id && m.po_id === p.id)?.level ?? 0} className="rounded border border-slate-300 px-1 py-0.5">
                                  <option value={0}>–</option><option value={1}>1</option><option value={2}>2</option><option value={3}>3</option>
                                </select>
                              </td>
                            ))}
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                  <p className="my-2 text-xs text-slate-500">1 = slight, 2 = moderate, 3 = substantial correlation.</p>
                  <Submit>Save mapping</Submit>
                </AdminForm>
              ) : <p className="text-sm text-slate-500">Add COs here and POs under <Link className="text-brand-700" href="/app/admin/outcomes">Program outcomes</Link> to map them.</p>}
            </Card>
          )}
        </div>
        <div className="grid content-start gap-4">
          <Card title="Import syllabus">
            <AdminForm action={importSyllabus.bind(null, id)} className="grid gap-2" resetOnSuccess>
              <textarea name="syllabus" rows={14} className="input font-mono text-xs" placeholder={"Paste the syllabus or textbook contents.\n\nWith AI connected, any format works.\nOtherwise use one chapter per line,\nsub-topics on lines starting with '-':\n\nRational Numbers\n- Properties of rational numbers\n- Rational numbers on the number line"} />
              <Submit pending="Importing…">Import chapters & sub-topics</Submit>
              <p className="text-xs text-slate-500">Imported items are added after existing ones. Nothing is deleted.</p>
            </AdminForm>
          </Card>
          <Card title="Details">
            <AdminForm action={saveSubject} className="grid gap-2">
              <input type="hidden" name="id" value={s.id} />
              <input name="name" defaultValue={s.name} className="input" required />
              <input name="code" defaultValue={s.code ?? ""} className="input" placeholder="Code" />
              <input name="grade" defaultValue={s.grade} className="input" required />
              <Submit className="btn-secondary">Save</Submit>
            </AdminForm>
          </Card>
        </div>
      </div>
    </>
  );
}
