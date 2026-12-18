"use server";

import { revalidatePath } from "next/cache";
import { requireUser, db, visibleSectionIds, audit } from "@/lib/auth";
import { dispatch, localize, queue } from "@/lib/notify";

export async function saveAttendance(sectionId: string, date: string, _: unknown, form: FormData) {
  const u = await requireUser("teacher", "hod", "principal");
  const { newlyAbsent, total } = await db(u, async (tx) => {
    if (!(await visibleSectionIds(u, tx)).includes(sectionId)) throw new Error("Not your section");
    const roster = await tx.q<{ id: string; name: string; prev: string | null; guardian_id: string | null; lang: string }>(
      `select u.id, u.name, a.status as prev, sp.guardian_id, coalesce(g.preferred_language, 'en') as lang
       from student_profiles sp join users u on u.id = sp.user_id left join users g on g.id = sp.guardian_id
       left join attendance a on a.student_id = u.id and a.date = $2::date where sp.section_id = $1`, [sectionId, date]);
    const newlyAbsent: typeof roster = [];
    for (const r of roster) {
      const status = String(form.get(`s_${r.id}`) ?? "present");
      if (!["present", "absent", "late"].includes(status)) continue;
      await tx.q(
        `insert into attendance (institution_id, section_id, student_id, date, status, marked_by) values ($1,$2,$3,$4,$5,$6)
         on conflict (student_id, date) do update set status = excluded.status, marked_by = excluded.marked_by`,
        [u.institutionId, sectionId, r.id, date, status, u.id]);
      if (status === "absent" && r.prev !== "absent" && r.guardian_id) newlyAbsent.push(r);
    }
    await audit(u, tx, "attendance.mark", { sectionId, date, absent: newlyAbsent.length });
    return { newlyAbsent, total: roster.length };
  });

  const when = new Date(date).toLocaleDateString("en-IN", { day: "numeric", month: "short" });
  const messages = await Promise.all(
    newlyAbsent.map(async (r) => ({
      r,
      body: await localize(`${r.name.split(" ")[0]} was marked absent today (${when}). If this is unexpected, please contact the class teacher. Reply to this message to share a leave reason.`, r.lang),
    })),
  );
  if (messages.length) {
    await db(u, async (tx) => {
      for (const m of messages)
        await queue(tx, { institutionId: u.institutionId, recipientId: m.r.guardian_id!, channel: "whatsapp", language: m.r.lang, subject: "Absence alert", body: m.body });
    });
    await dispatch(u.institutionId);
  }
  revalidatePath("/app/attendance");
  return { message: `Saved for ${total} students. ${messages.length} parent absence alert(s) sent.` };
}
