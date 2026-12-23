"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { describeImage, visionProvider } from "@/lib/ai";
import { requireUser, db, visibleSectionIds, audit } from "@/lib/auth";
import { dispatch, localize, queue } from "@/lib/notify";

export async function saveAttendance(sectionId: string, date: string, _: unknown, form: FormData) {
  const u = await requireUser("teacher", "hod", "principal");
  const { newlyAbsent, total } = await db(u, async (tx) => {
    if (!(await visibleSectionIds(u, tx)).includes(sectionId)) throw new Error("Not your section");
    const roster = await tx.q<{ id: string; name: string; prev: string | null; guardian_id: string | null; lang: string; on_leave: boolean }>(
      `select u.id, u.name, a.status as prev, sp.guardian_id, coalesce(g.preferred_language, 'en') as lang,
              exists (select 1 from leave_requests l where l.student_id = u.id and l.status = 'approved' and $2::date between l.from_date and l.to_date) as on_leave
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
      // parents who applied for approved leave don't get an "unexpected absence" alert
      if (status === "absent" && r.prev !== "absent" && r.guardian_id && !r.on_leave) newlyAbsent.push(r);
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

/**
 * Read a photo of the paper register (or a written absentee list) and pre-fill the marks.
 * Nothing is saved: the teacher checks the pre-filled sheet and presses Save.
 */
export async function scanRegister(sectionId: string, date: string, _: unknown, form: FormData): Promise<{ error?: string; message?: string }> {
  const u = await requireUser("teacher", "hod", "principal");
  const file = form.get("file");
  if (!(file instanceof File) || !file.size) return { error: "Choose a photo of the register page." };
  if (!/\.(jpe?g|png|webp)$/i.test(file.name)) return { error: "Upload a photo (JPG, PNG or WebP) of the register page." };
  if (file.size > 12 * 1024 * 1024) return { error: "That photo is over 12 MB." };
  if (!visionProvider()) return { error: "Reading register photos needs an AI provider with vision (set GEMINI_API_KEY)." };
  const roster = await db(u, async (tx) => {
    if (!(await visibleSectionIds(u, tx)).includes(sectionId)) return null;
    return tx.q<{ roll_no: string; name: string }>(
      "select sp.roll_no, u.name from student_profiles sp join users u on u.id = sp.user_id where sp.section_id = $1 and u.active order by sp.roll_no", [sectionId]);
  });
  if (!roster) return { error: "Not your section." };
  const d = new Date(`${date}T00:00:00`);
  const day = d.getDate();
  const prompt = `This is a photo of an Indian school's paper attendance register, or a handwritten list of absent students.
Class roster (roll number — name):
${roster.map((r) => `${r.roll_no} — ${r.name}`).join("\n")}

Find the marks for day ${day} (${d.toLocaleDateString("en-IN", { day: "numeric", month: "long", year: "numeric" })}).
In a register grid that is the column headed ${day}; "A", "Ab", "×", "0" or a circle mean absent, "L" or "LT" means late, "P", "✓", "/" or blank means present.
If the photo is a simple list of names or roll numbers instead, everyone listed is absent.
Match rows to the roster by roll number first, then by name. Return ONLY JSON:
{"absent": ["roll numbers"], "late": ["roll numbers"], "confidence": "high" | "medium" | "low", "note": "anything unclear, in one sentence"}`;
  let out: { absent?: unknown[]; late?: unknown[]; confidence?: string; note?: string };
  try {
    const mime = file.name.toLowerCase().endsWith(".png") ? "image/png" : file.name.toLowerCase().endsWith(".webp") ? "image/webp" : "image/jpeg";
    const text = (await describeImage(prompt, `data:${mime};base64,${Buffer.from(await file.arrayBuffer()).toString("base64")}`)) ?? "";
    out = JSON.parse(text.match(/\{[\s\S]*\}/)?.[0] ?? "{}");
  } catch (e) {
    return { error: `Could not read the photo: ${(e as Error).message}` };
  }
  // "1", "01" and "Roll 1" all mean roll 01
  const norm = (x: string) => x.replace(/^(roll\s*(no\.?)?\s*)/i, "").trim().replace(/^0+(?=\d)/, "").toLowerCase();
  const byNorm = new Map(roster.map((r) => [norm(r.roll_no), r.roll_no]));
  const pick = (xs: unknown[] | undefined) => [...new Set((xs ?? []).map((x) => byNorm.get(norm(String(x)))).filter((x): x is string => !!x))];
  const absent = pick(out.absent);
  const late = pick(out.late).filter((r) => !absent.includes(r));
  const q = new URLSearchParams({ section: sectionId, date, scan: out.confidence ?? "medium", absent: absent.join(","), late: late.join(",") });
  if (out.note) q.set("note", String(out.note).slice(0, 200));
  redirect(`/app/attendance?${q}`);
}
