import { getUser, db, isStaff } from "@/lib/auth";
import { manageableSession, qrToken, SLOT_MS } from "@/lib/checkin";

/** Live data for the lecturer's projector screen: the current rotating QR token and who has checked in. Polled every few seconds. */
export async function GET(_: Request, { params }: { params: Promise<{ id: string }> }) {
  const u = await getUser();
  if (!u || !isStaff(u.role)) return Response.json({ error: "Unauthorized" }, { status: 401 });
  const { id } = await params;
  const data = await db(u, async (tx) => {
    const s = await manageableSession(u, tx, id);
    if (!s) return null;
    const [meta, rows, roster] = await Promise.all([
      tx.one<{ open: boolean; ends_at: string }>("select (closed_at is null and ends_at > now()) as open, ends_at from class_sessions where id = $1", [id]),
      tx.q<{ id: string; student_id: string; name: string; roll_no: string | null; checked_at: string; status: string; reasons: string[]; method: string; distance_m: number | null; has_selfie: boolean }>(
        `select c.id, c.student_id, u.name, sp.roll_no, c.checked_at, c.status, c.reasons, c.method, c.distance_m, c.selfie is not null as has_selfie
         from session_checkins c join users u on u.id = c.student_id left join student_profiles sp on sp.user_id = c.student_id
         where c.session_id = $1 order by c.checked_at desc`, [id]),
      tx.one<{ n: number }>("select count(*)::int as n from student_profiles where section_id = $1", [s.section_id]),
    ]);
    return {
      open: meta!.open, endsAt: meta!.ends_at, roster: roster!.n,
      token: meta!.open ? qrToken(s.secret, id) : null, slotMs: SLOT_MS,
      nextAt: (Math.floor(Date.now() / SLOT_MS) + 1) * SLOT_MS,
      checkins: rows,
    };
  });
  if (!data) return Response.json({ error: "Not found" }, { status: 404 });
  return Response.json(data, { headers: { "Cache-Control": "no-store" } });
}
