"use server";

import { revalidatePath } from "next/cache";
import { requireUser, db, visibleSectionIds, audit } from "@/lib/auth";

type State = { error?: string; message?: string } | null;

/** Replace a section's weekly timetable. The teacher for each slot comes from teacher assignments. */
export async function saveTimetable(sectionId: string, _: State, f: FormData): Promise<State> {
  const u = await requireUser("management", "principal");
  return db(u, async (tx) => {
    if (!(await visibleSectionIds(u, tx)).includes(sectionId)) return { error: "Not your section." };
    const teachers = new Map((await tx.q<{ subject_id: string; teacher_id: string }>(
      "select distinct on (subject_id) subject_id, teacher_id from teacher_assignments where section_id = $1 order by subject_id, teacher_id", [sectionId])).map((r) => [r.subject_id, r.teacher_id]));
    const slots: { day: number; period: number; subject: string; teacher: string | null; room: string | null }[] = [];
    for (const [k, v] of f.entries()) {
      const m = k.match(/^c_(\d)_(\d{1,2})$/);
      if (!m || !String(v)) continue;
      const subject = String(v);
      if (subject !== "free" && !teachers.has(subject)) return { error: "A chosen subject isn't assigned to this section. Assign a teacher first." };
      slots.push({ day: Number(m[1]), period: Number(m[2]), subject, teacher: teachers.get(subject) ?? null, room: String(f.get(`r_${m[1]}_${m[2]}`) ?? "").trim() || null });
    }
    // a teacher can't be in two classes at once
    const clashes = await tx.q<{ day: number; period: number; teacher: string; section: string }>(
      `select t.day, t.period, u.name as teacher, s.grade || ' ' || s.name as section
       from timetable_slots t join users u on u.id = t.teacher_id join sections s on s.id = t.section_id
       join jsonb_to_recordset($2::jsonb) as x(day int, period int, teacher uuid) on x.day = t.day and x.period = t.period and x.teacher = t.teacher_id
       where t.section_id <> $1`, [sectionId, JSON.stringify(slots.filter((s) => s.teacher).map((s) => ({ day: s.day, period: s.period, teacher: s.teacher })))]);
    if (clashes.length) {
      const d = ["", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];
      return { error: `Clash: ${clashes.slice(0, 3).map((c) => `${c.teacher} already teaches ${c.section} on ${d[c.day]} period ${c.period}`).join("; ")}.` };
    }
    await tx.q("delete from timetable_slots where section_id = $1", [sectionId]);
    for (const s of slots)
      await tx.q("insert into timetable_slots (institution_id, section_id, day, period, subject_id, teacher_id, room) values ($1,$2,$3,$4,$5,$6,$7)",
        [u.institutionId, sectionId, s.day, s.period, s.subject === "free" ? null : s.subject, s.teacher, s.room]);
    await audit(u, tx, "timetable.save", { sectionId, slots: slots.length });
    revalidatePath("/app/timetable");
    return { message: `Saved ${slots.length} periods. Teachers and parents see the change straight away.` };
  });
}

/** School bell timings, one per line: "1 09:00 09:45". */
export async function savePeriods(_: State, f: FormData): Promise<State> {
  const u = await requireUser("management");
  const out: { label: string; start: string; end: string }[] = [];
  for (const l of String(f.get("periods") ?? "").split("\n").map((x) => x.trim()).filter(Boolean)) {
    const m = l.match(/^(\S+)\s+(\d{1,2}:\d{2})\s+(\d{1,2}:\d{2})$/);
    if (!m) return { error: `Can't read “${l}”. Use: LABEL START END, e.g. “1 09:00 09:45”.` };
    out.push({ label: m[1], start: m[2].padStart(5, "0"), end: m[3].padStart(5, "0") });
  }
  if (!out.length || out.length > 12) return { error: "Enter between 1 and 12 periods." };
  await db(u, async (tx) => {
    await tx.q("update institutions set periods = $1", [JSON.stringify(out)]);
    await audit(u, tx, "settings.periods", { periods: out.length });
  });
  revalidatePath("/app/timetable");
  return { message: "School timings saved." };
}
