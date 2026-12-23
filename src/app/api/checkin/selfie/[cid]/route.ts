import { getUser, db, isStaff, visibleSectionIds } from "@/lib/auth";

/** A check-in selfie: for the lecturer who ran the class, leaders over that class, or the student who took it. */
export async function GET(_: Request, { params }: { params: Promise<{ cid: string }> }) {
  const u = await getUser();
  if (!u || u.role === "parent") return new Response("Unauthorized", { status: 401 });
  const { cid } = await params;
  if (!/^[0-9a-f-]{36}$/i.test(cid)) return new Response("Not found", { status: 404 });
  const selfie = await db(u, async (tx) => {
    const r = await tx.one<{ selfie: string | null; student_id: string; teacher_id: string; section_id: string }>(
      `select c.selfie, c.student_id, s.teacher_id, s.section_id from session_checkins c join class_sessions s on s.id = c.session_id where c.id = $1`, [cid]);
    if (!r) return null;
    if (u.role === "student") return r.student_id === u.id ? r.selfie : null;
    if (!isStaff(u.role)) return null;
    return r.teacher_id === u.id || (await visibleSectionIds(u, tx)).includes(r.section_id) ? r.selfie : null;
  });
  const m = selfie?.match(/^data:image\/jpeg;base64,(.+)$/);
  if (!m) return new Response("Not found", { status: 404 });
  return new Response(Buffer.from(m[1], "base64"), { headers: { "Content-Type": "image/jpeg", "Cache-Control": "private, max-age=3600" } });
}
