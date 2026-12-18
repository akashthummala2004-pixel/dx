"use server";

import { revalidatePath } from "next/cache";
import { requireUser, db, audit, visibleSectionIds } from "@/lib/auth";

export async function saveCoverage(sectionId: string, subjectId: string, form: FormData) {
  const u = await requireUser("teacher", "hod", "principal");
  await db(u, async (tx) => {
    if (!(await visibleSectionIds(u, tx)).includes(sectionId)) throw new Error("Not your section");
    const topics = await tx.q<{ id: string }>("select id from topics where subject_id = $1 and parent_id is not null", [subjectId]);
    for (const t of topics) {
      const on = form.get(`t_${t.id}`) === "on";
      const date = String(form.get(`d_${t.id}`) ?? "") || new Date().toISOString().slice(0, 10);
      if (on)
        await tx.q(
          `insert into syllabus_progress (institution_id, section_id, topic_id, covered_on) values ($1,$2,$3,$4)
           on conflict (section_id, topic_id) do update set covered_on = excluded.covered_on`,
          [u.institutionId, sectionId, t.id, date]);
      else await tx.q("delete from syllabus_progress where section_id = $1 and topic_id = $2", [sectionId, t.id]);
    }
    await audit(u, tx, "syllabus.coverage", { sectionId, subjectId });
  });
  revalidatePath("/app/syllabus");
}
