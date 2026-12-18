import { requireUser, db } from "@/lib/auth";
import { Card, PageHeader } from "@/components/ui";
import { AdminButton, AdminForm } from "@/components/admin-form";
import { Submit } from "@/components/form-bits";
import { AdminTabs } from "../tabs";
import { deleteOutcome, saveOutcome } from "../actions";

const NBA_POS = [
  ["PO1", "Engineering knowledge"], ["PO2", "Problem analysis"], ["PO3", "Design/development of solutions"],
  ["PO4", "Conduct investigations of complex problems"], ["PO5", "Modern tool usage"], ["PO6", "The engineer and society"],
  ["PO7", "Environment and sustainability"], ["PO8", "Ethics"], ["PO9", "Individual and team work"],
  ["PO10", "Communication"], ["PO11", "Project management and finance"], ["PO12", "Life-long learning"],
];

export default async function Outcomes() {
  const u = await requireUser("management", "principal", "hod");
  const pos = await db(u, (tx) => tx.q<{ id: string; code: string; description: string }>("select id, code, description from program_outcomes order by length(code), code"));
  const missing = NBA_POS.filter(([c]) => !pos.some((p) => p.code === c));
  return (
    <>
      <PageHeader title="Administration" subtitle="Program outcomes (POs/PSOs) used in CO-PO attainment" />
      <AdminTabs u={u} active="outcomes" />
      <div className="grid gap-4 lg:grid-cols-2">
        <Card title={`Program outcomes (${pos.length})`}>
          <ul className="grid gap-1 text-sm">
            {pos.map((p) => (
              <li key={p.id} className="flex items-start gap-2"><b className="w-14 shrink-0">{p.code}</b><span className="flex-1">{p.description}</span>
                <AdminButton action={deleteOutcome.bind(null, "po", p.id, "/app/admin/outcomes")} confirm={`Delete ${p.code}? Its CO mappings are removed too.`}>✕</AdminButton></li>
            ))}
          </ul>
        </Card>
        <div className="grid content-start gap-4">
          <Card title="Add outcome">
            <AdminForm action={saveOutcome} className="flex gap-2" resetOnSuccess>
              <input name="code" className="input !w-24" placeholder="PSO1" required />
              <input name="description" className="input" placeholder="Statement" required />
              <Submit>Add</Submit>
            </AdminForm>
          </Card>
          {missing.length > 0 && (
            <Card title="NBA standard POs">
              <p className="mb-2 text-sm text-slate-600">Add the standard graduate attributes with one click each:</p>
              <div className="grid gap-1">
                {missing.map(([c, d]) => (
                  <AdminForm key={c} action={saveOutcome} className="flex items-center gap-2 text-sm">
                    <input type="hidden" name="code" value={c} /><input type="hidden" name="description" value={d} />
                    <span className="flex-1"><b>{c}</b> {d}</span><Submit className="btn-ghost !py-0.5 text-xs">Add</Submit>
                  </AdminForm>
                ))}
              </div>
            </Card>
          )}
        </div>
      </div>
    </>
  );
}
