import { requireUser, db, visibleSectionIds, type User } from "@/lib/auth";
import type { Tx } from "@/lib/db";
import { DAYS, parentChildren, schoolPeriods, todayDow, type Period } from "@/lib/school";
import { Card, Empty, PageHeader } from "@/components/ui";
import { ActionForm, Submit } from "@/components/form-bits";
import { ChildSwitcher } from "@/components/child-switcher";
import { savePeriods, saveTimetable } from "./actions";

type Slot = { day: number; period: number; subject: string | null; subject_id: string | null; teacher: string | null; room: string | null; section?: string };

export default async function Timetable({ searchParams }: { searchParams: Promise<{ section?: string; child?: string }> }) {
  const u = await requireUser("management", "principal", "hod", "teacher", "parent", "student");
  const sp = await searchParams;
  if (u.role === "teacher") return <TeacherWeek u={u} />;
  if (u.role === "parent" || u.role === "student") return <FamilyWeek u={u} child={sp.child} />;
  return <AdminEditor u={u} section={sp.section} />;
}

function Grid({ periods, slots, show }: { periods: Period[]; slots: Slot[]; show: "teacher" | "section" }) {
  const today = todayDow();
  const at = (d: number, p: number) => slots.filter((s) => s.day === d && s.period === p);
  return (
    <div className="overflow-x-auto">
      <table className="w-full min-w-[44rem] table-fixed text-sm">
        <thead><tr><th className="th w-24">Period</th>{DAYS.map((d, i) => <th key={d} className={`th text-center ${today === i + 1 ? "text-brand-700" : ""}`}>{d}{today === i + 1 && " · today"}</th>)}</tr></thead>
        <tbody className="divide-y divide-slate-100">
          {periods.map((p, pi) => (
            <tr key={p.label}>
              <td className="py-2 pr-2 text-xs text-slate-500"><b className="text-slate-800">{p.label}</b><div>{p.start}–{p.end}</div></td>
              {DAYS.map((_, di) => (
                <td key={di} className={`p-1 align-top ${today === di + 1 ? "bg-brand-50/50" : ""}`}>
                  {at(di + 1, pi + 1).map((s, k) => s.subject ? (
                    <div key={k} className="rounded-md bg-white px-2 py-1 ring-1 ring-slate-200">
                      <div className="truncate font-medium">{s.subject}</div>
                      <div className="truncate text-xs text-slate-500">{show === "teacher" ? s.section : s.teacher}{s.room ? ` · ${s.room}` : ""}</div>
                    </div>
                  ) : <div key={k} className="px-2 py-1 text-xs text-slate-400">Free</div>)}
                </td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

async function TeacherWeek({ u }: { u: User }) {
  const { periods, slots } = await db(u, async (tx) => ({
    periods: await schoolPeriods(tx),
    slots: await tx.q<Slot>(
      `select t.day, t.period, sub.name as subject, t.subject_id, null as teacher, t.room, s.grade || ' ' || s.name as section
       from timetable_slots t join subjects sub on sub.id = t.subject_id join sections s on s.id = t.section_id where t.teacher_id = $1`, [u.id]),
  }));
  return (
    <>
      <PageHeader title="My timetable" subtitle={`${slots.length} periods a week`} />
      <Card>{slots.length === 0 ? <Empty title="Your timetable hasn't been published yet." /> : <Grid periods={periods} slots={slots} show="teacher" />}</Card>
    </>
  );
}

async function FamilyWeek({ u, child }: { u: User; child?: string }) {
  const data = await db(u, async (tx) => {
    const fam = u.role === "parent" ? await parentChildren(u, tx, child)
      : { kids: [], child: await tx.one<{ id: string; name: string; section_id: string; section: string }>("select u.id, u.name, sp.section_id, s.grade || ' ' || s.name as section from users u join student_profiles sp on sp.user_id = u.id join sections s on s.id = sp.section_id where u.id = $1", [u.id]) };
    if (!fam.child) return null;
    return { ...fam, periods: await schoolPeriods(tx), slots: await sectionSlots(tx, fam.child.section_id) };
  });
  if (!data) return <Empty title="No student linked to your account yet." />;
  return (
    <>
      <PageHeader title="Timetable" subtitle={`${data.child!.name} · ${data.child!.section}`} />
      <ChildSwitcher kids={data.kids} active={data.child!.id} path="/app/timetable" />
      <Card>{data.slots.length === 0 ? <Empty title="The class timetable hasn't been published yet." /> : <Grid periods={data.periods} slots={data.slots} show="section" />}</Card>
    </>
  );
}

async function sectionSlots(tx: Tx, sectionId: string) {
  return tx.q<Slot>(
    `select t.day, t.period, sub.name as subject, t.subject_id, u.name as teacher, t.room
     from timetable_slots t left join subjects sub on sub.id = t.subject_id left join users u on u.id = t.teacher_id where t.section_id = $1`, [sectionId]);
}

async function AdminEditor({ u, section }: { u: User; section?: string }) {
  const data = await db(u, async (tx) => {
    const ids = await visibleSectionIds(u, tx);
    const sections = await tx.q<{ id: string; label: string }>(
      "select s.id, s.grade || ' ' || s.name || ' · ' || b.name as label from sections s join branches b on b.id = s.branch_id where s.id = any($1::uuid[]) order by b.name, s.grade, s.name", [ids]);
    const sid = sections.find((s) => s.id === section)?.id ?? sections[0]?.id;
    if (!sid) return null;
    const subjects = await tx.q<{ id: string; name: string; teacher: string }>(
      `select distinct on (sub.id) sub.id, sub.name, t.name as teacher from teacher_assignments ta join subjects sub on sub.id = ta.subject_id join users t on t.id = ta.teacher_id
       where ta.section_id = $1 order by sub.id, t.name`, [sid]);
    return { sections, sid, subjects, periods: await schoolPeriods(tx), slots: await sectionSlots(tx, sid) };
  });
  if (!data) return <Empty title="No sections yet." />;
  const canEdit = u.role !== "hod";
  const slotAt = (d: number, p: number) => data.slots.find((s) => s.day === d && s.period === p);
  return (
    <>
      <PageHeader title="Timetable" subtitle="Weekly class timetables. Teachers come from subject assignments; double-booking a teacher is blocked." />
      <form className="no-print mb-4 flex items-end gap-2">
        <div><label className="label">Section</label><select name="section" defaultValue={data.sid} className="input">{data.sections.map((s) => <option key={s.id} value={s.id}>{s.label}</option>)}</select></div>
        <button className="btn-secondary">Load</button>
      </form>
      <div className="grid gap-4 xl:grid-cols-4">
        <Card title={data.sections.find((s) => s.id === data.sid)!.label} className="xl:col-span-3">
          {!canEdit ? <Grid periods={data.periods} slots={data.slots} show="section" /> : data.subjects.length === 0 ? <Empty title="Assign teachers to this section first (Administration → Teacher assignments)." /> : (
            <ActionForm key={data.sid} action={saveTimetable.bind(null, data.sid)}>
              <div className="overflow-x-auto">
                <table className="w-full min-w-[52rem] table-fixed text-sm">
                  <thead><tr><th className="th w-20">Period</th>{DAYS.map((d) => <th key={d} className="th">{d}</th>)}</tr></thead>
                  <tbody className="divide-y divide-slate-100">
                    {data.periods.map((p, pi) => (
                      <tr key={p.label}>
                        <td className="py-1 text-xs text-slate-500"><b className="text-slate-800">{p.label}</b><div>{p.start}</div></td>
                        {DAYS.map((_, di) => {
                          const s = slotAt(di + 1, pi + 1);
                          return (
                            <td key={di} className="p-0.5">
                              <select name={`c_${di + 1}_${pi + 1}`} defaultValue={s ? s.subject_id ?? "free" : ""} className="input !px-1 !py-1 text-xs">
                                <option value="">–</option><option value="free">Free / games</option>
                                {data.subjects.map((x) => <option key={x.id} value={x.id}>{x.name}</option>)}
                              </select>
                              <input name={`r_${di + 1}_${pi + 1}`} defaultValue={s?.room ?? ""} placeholder="room" className="input mt-0.5 !px-1 !py-0.5 text-[11px]" />
                            </td>
                          );
                        })}
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
              <div className="mt-3"><Submit pending="Checking clashes & saving…">Save timetable</Submit></div>
            </ActionForm>
          )}
        </Card>
        <div className="grid content-start gap-4">
          <Card title="Subject teachers">
            <ul className="grid gap-1 text-sm">{data.subjects.map((s) => <li key={s.id}><b>{s.name}</b> <span className="text-slate-500">· {s.teacher}</span></li>)}</ul>
          </Card>
          <Card title="School timings">
            {u.role === "management" ? (
              <ActionForm action={savePeriods} className="grid gap-2">
                <textarea name="periods" rows={9} className="input font-mono text-sm" defaultValue={data.periods.map((p) => `${p.label} ${p.start} ${p.end}`).join("\n")} />
                <p className="text-xs text-slate-500">One period per line: label, start, end.</p>
                <Submit className="btn-secondary">Save timings</Submit>
              </ActionForm>
            ) : <ul className="text-sm">{data.periods.map((p) => <li key={p.label}>{p.label}: {p.start}–{p.end}</li>)}</ul>}
          </Card>
        </div>
      </div>
    </>
  );
}
