import Link from "next/link";
import { requireUser, db, isLeader, visibleSectionIds, type User } from "@/lib/auth";
import { attendanceAdvice, pctOf, REQUIRED_PCT, scanPass, SESSION_KINDS, subjectAttendance, verifyQrToken, type SessionKind } from "@/lib/checkin";
import { Badge, Card, Empty, Notice, PageHeader, fmtDate } from "@/components/ui";
import { ActionForm, Submit } from "@/components/form-bits";
import { startSession } from "./actions";
import { CheckinFlow } from "./flow";

export default async function CheckinPage({ searchParams }: { searchParams: Promise<{ s?: string; t?: string }> }) {
  const u = await requireUser();
  if (!u.selfCheckin)
    return <><PageHeader title="Class attendance" /><Empty title="Self check-in is switched off">Management can turn it on in Administration → Institution.</Empty></>;
  if (u.role === "student") return <StudentView u={u} sp={await searchParams} />;
  if (u.role === "parent") return <Empty title="Not available" />;
  return <StaffView u={u} />;
}

const pctTone = (p: number | null) => (p == null ? "text-slate-400" : p >= REQUIRED_PCT ? "text-emerald-700" : p >= REQUIRED_PCT - 10 ? "text-amber-700" : "text-red-700");
const time = (d: string) => new Date(d).toLocaleTimeString("en-IN", { hour: "numeric", minute: "2-digit", timeZone: "Asia/Kolkata" });

/* ───────── student ───────── */

async function StudentView({ u, sp }: { u: User; sp: { s?: string; t?: string } }) {
  const d = await db(u, async (tx) => {
    const me = await tx.one<{ section_id: string; section: string }>(
      "select sp.section_id, s.grade || ' ' || s.name as section from student_profiles sp join sections s on s.id = sp.section_id where sp.user_id = $1", [u.id]);
    if (!me) return null;
    const [open, rows, recent] = await Promise.all([
      tx.q<{ id: string; subject: string; kind: SessionKind; teacher: string; room: string | null; started_at: string; ends_at: string; mine: string | null }>(
        `select s.id, sub.name as subject, s.kind, t.name as teacher, s.room, s.started_at, s.ends_at,
                (select c.status from session_checkins c where c.session_id = s.id and c.student_id = $2) as mine
         from class_sessions s join subjects sub on sub.id = s.subject_id join users t on t.id = s.teacher_id
         where s.section_id = $1 and s.closed_at is null and s.ends_at > now() order by s.started_at desc`, [me.section_id, u.id]),
      subjectAttendance(tx, u.id, me.section_id),
      tx.q<{ id: string; subject: string; kind: SessionKind; started_at: string; status: string | null; method: string | null; open: boolean }>(
        `select s.id, sub.name as subject, s.kind, s.started_at, c.status, c.method, (s.closed_at is null and s.ends_at > now()) as open
         from class_sessions s join subjects sub on sub.id = s.subject_id
         left join session_checkins c on c.session_id = s.id and c.student_id = $2
         where s.section_id = $1 order by s.started_at desc limit 15`, [me.section_id, u.id]),
    ]);
    // Opened from the phone camera: verify the projector code now, hand back a short pass for the selfie step.
    let scanned: { sessionId: string; pass: string } | null = null, scanError: string | null = null;
    if (sp.s && sp.t) {
      const s = await tx.one<{ id: string; secret: string; section_id: string }>("select id, secret, section_id from class_sessions where id = $1 and closed_at is null and ends_at > now()",
        [/^[0-9a-f-]{36}$/i.test(sp.s) ? sp.s : "00000000-0000-0000-0000-000000000000"]);
      if (!s || s.section_id !== me.section_id) scanError = "That code isn't for an open class in your section.";
      else if (!verifyQrToken(s.secret, s.id, sp.t)) scanError = "That code has expired. Open Class attendance and scan the code on the screen again.";
      else scanned = { sessionId: s.id, pass: scanPass(s.id, u.id) };
    }
    return { me, open, rows, recent, scanned, scanError };
  });
  if (!d) return <Empty title="Your student profile isn't set up yet." />;

  // subject × class type grid
  const subjects = [...new Map(d.rows.map((r) => [r.subject_id, r.subject])).entries()];
  const cell = (sid: string, k: SessionKind) => d.rows.find((r) => r.subject_id === sid && r.kind === k);
  const total = d.rows.reduce((a, r) => ({ held: a.held + r.held, attended: a.attended + r.attended }), { held: 0, attended: 0 });
  const overall = pctOf(total.attended, total.held);
  const pending = d.open.filter((s) => !s.mine);

  return (
    <>
      <PageHeader title="Class attendance" subtitle={`${d.me.section} · take a selfie, then scan the code your lecturer shows on the screen`} />
      {d.scanError && <div className="mb-4"><Notice tone="amber">{d.scanError}</Notice></div>}

      <div className="mb-4 grid gap-4 lg:grid-cols-3">
        <Card title="Mark attendance" className="lg:col-span-2">
          {d.open.length === 0 && !d.scanned ? (
            <Empty title="No class is taking attendance right now">When your lecturer starts attendance, it shows up here. Keep this page open, it refreshes when you tap Mark attendance.</Empty>
          ) : (
            <div className="grid gap-3">
              {d.open.map((s) => (
                <div key={s.id} className="flex flex-wrap items-center justify-between gap-2 rounded-lg bg-slate-50 px-3 py-2 ring-1 ring-slate-200">
                  <div className="min-w-0">
                    <div className="font-medium">{s.subject} <Badge tone="blue">{SESSION_KINDS[s.kind].short} · {SESSION_KINDS[s.kind].label}</Badge></div>
                    <div className="text-xs text-slate-500">{s.teacher}{s.room ? ` · ${s.room}` : ""} · started {time(s.started_at)} · closes {time(s.ends_at)}</div>
                  </div>
                  {s.mine === "present" ? <Badge tone="green">Marked present</Badge> : s.mine === "review" ? <Badge tone="amber">Waiting for lecturer</Badge> : s.mine === "rejected" ? <Badge tone="red">Rejected</Badge> : <Badge tone="amber">Not marked</Badge>}
                </div>
              ))}
              {(pending.length > 0 || d.scanned) && <CheckinFlow scanned={d.scanned} />}
            </div>
          )}
        </Card>
        <Card title="Overall">
          <div className={`font-display text-4xl font-semibold ${pctTone(overall)}`}>{overall == null ? "–" : `${overall}%`}</div>
          <div className="mt-1 text-sm text-slate-600">{total.attended} of {total.held} classes attended</div>
          <p className="mt-3 text-xs text-slate-500">You need at least {REQUIRED_PCT}% in every subject to sit the end-semester exam. Check-ins waiting for your lecturer&apos;s review count once approved.</p>
        </Card>
      </div>

      <Card title="Subject-wise attendance">
        {subjects.length === 0 ? <p className="text-sm text-slate-600">No classes recorded yet.</p> : (
          <div className="overflow-x-auto">
            <table className="w-full">
              <thead><tr><th className="th">Subject</th>{(Object.keys(SESSION_KINDS) as SessionKind[]).map((k) => <th key={k} className="th text-center">{k} <span className="font-normal normal-case text-slate-400">{SESSION_KINDS[k].label}</span></th>)}<th className="th text-center">Total</th><th className="th">To stay above {REQUIRED_PCT}%</th></tr></thead>
              <tbody className="divide-y divide-slate-100">
                {subjects.map(([sid, name]) => {
                  const rs = d.rows.filter((r) => r.subject_id === sid);
                  const h = rs.reduce((n, r) => n + r.held, 0), a = rs.reduce((n, r) => n + r.attended, 0), p = pctOf(a, h);
                  const adv = attendanceAdvice(a, h);
                  return (
                    <tr key={sid}>
                      <td className="td font-medium">{name}</td>
                      {(Object.keys(SESSION_KINDS) as SessionKind[]).map((k) => {
                        const c = cell(sid, k);
                        return <td key={k} className="td text-center tabular-nums">{c ? <><div className={pctTone(pctOf(c.attended, c.held))}>{pctOf(c.attended, c.held)}%</div><div className="text-[11px] text-slate-500">{c.attended}/{c.held}</div></> : <span className="text-slate-300">–</span>}</td>;
                      })}
                      <td className={`td text-center font-semibold tabular-nums ${pctTone(p)}`}>{p}%<div className="text-[11px] font-normal text-slate-500">{a}/{h}</div></td>
                      <td className="td text-sm">{adv?.kind === "need" ? <span className="text-red-700">Attend the next <b>{adv.n}</b> class{adv.n === 1 ? "" : "es"}</span> : adv ? <span className="text-emerald-700">{adv.n === 0 ? "On track: don’t miss the next one" : `Can miss ${adv.n} class${adv.n === 1 ? "" : "es"}`}</span> : null}</td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </Card>

      <Card title="Recent classes" className="mt-4">
        {d.recent.length === 0 ? <p className="text-sm text-slate-600">Nothing yet.</p> : (
          <ul className="divide-y divide-slate-100">
            {d.recent.map((r) => (
              <li key={r.id} className="flex items-center justify-between gap-2 py-2 text-sm">
                <div className="min-w-0"><span className="font-medium">{r.subject}</span> <span className="text-slate-500">· {SESSION_KINDS[r.kind].short} · {fmtDate(r.started_at)} {time(r.started_at)}</span></div>
                {r.status === "present" ? <Badge tone="green">{r.method === "manual" ? "Present (marked by lecturer)" : "Present"}</Badge> : r.status === "review" ? <Badge tone="amber">In review</Badge> : r.status === "rejected" ? <Badge tone="red">Rejected</Badge> : r.open ? <Badge tone="amber">Open now: mark attendance</Badge> : <Badge tone="red">Absent</Badge>}
              </li>
            ))}
          </ul>
        )}
      </Card>
    </>
  );
}

/* ───────── lecturer / leaders ───────── */

async function StaffView({ u }: { u: User }) {
  const d = await db(u, async (tx) => {
    const ids = await visibleSectionIds(u, tx);
    const classes = isLeader(u.role)
      ? await tx.q<{ section_id: string; subject_id: string; label: string }>(
          `select distinct ta.section_id, ta.subject_id, s.grade || ' ' || s.name || ' · ' || sub.name as label
           from teacher_assignments ta join sections s on s.id = ta.section_id join subjects sub on sub.id = ta.subject_id
           where ta.section_id = any($1::uuid[]) order by 3`, [ids])
      : await tx.q<{ section_id: string; subject_id: string; label: string }>(
          `select ta.section_id, ta.subject_id, s.grade || ' ' || s.name || ' · ' || sub.name as label
           from teacher_assignments ta join sections s on s.id = ta.section_id join subjects sub on sub.id = ta.subject_id
           where ta.teacher_id = $1 order by 3`, [u.id]);
    const sessions = await tx.q<{ id: string; section: string; subject: string; kind: SessionKind; teacher: string; started_at: string; open: boolean; present: number; review: number; roster: number }>(
      `select s.id, sec.grade || ' ' || sec.name as section, sub.name as subject, s.kind, t.name as teacher, s.started_at,
              (s.closed_at is null and s.ends_at > now()) as open,
              (select count(*) from session_checkins c where c.session_id = s.id and c.status = 'present')::int as present,
              (select count(*) from session_checkins c where c.session_id = s.id and c.status = 'review')::int as review,
              (select count(*) from student_profiles sp where sp.section_id = s.section_id)::int as roster
       from class_sessions s join sections sec on sec.id = s.section_id join subjects sub on sub.id = s.subject_id join users t on t.id = s.teacher_id
       where ${isLeader(u.role) ? "s.section_id = any($1::uuid[])" : "s.teacher_id = $1"}
       order by s.started_at desc limit 30`, [isLeader(u.role) ? ids : u.id]);
    return { classes, sessions };
  });
  const live = d.sessions.filter((s) => s.open);
  return (
    <>
      <PageHeader title="Class attendance" subtitle="Start attendance, put the QR code on the projector, and students mark themselves present with a selfie and a scan."
        actions={<Link href="/app/checkin/report" className="btn-secondary">Attendance report</Link>} />
      {live.length > 0 && (
        <div className="mb-4"><Notice tone="green">
          {live.map((s) => <span key={s.id} className="mr-4">Live now: <b>{s.section} · {s.subject}</b> ({s.present}/{s.roster}) <Link href={`/app/checkin/${s.id}`} className="font-semibold underline">Open QR screen</Link></span>)}
        </Notice></div>
      )}
      <div className="grid items-start gap-4 lg:grid-cols-3">
        <Card title="Start attendance">
          {d.classes.length === 0 ? <p className="text-sm text-slate-600">No classes are assigned to you yet.</p> : (
            <ActionForm action={startSession} className="grid gap-3">
              <label className="grid gap-1 text-sm"><span className="font-medium">Class &amp; subject</span>
                <select name="class" className="input" required>{d.classes.map((c) => <option key={c.section_id + c.subject_id} value={`${c.section_id}:${c.subject_id}`}>{c.label}</option>)}</select>
              </label>
              <fieldset className="grid gap-1 text-sm"><legend className="mb-1 font-medium">Class type</legend>
                <div className="flex flex-wrap gap-2">
                  {(Object.keys(SESSION_KINDS) as SessionKind[]).map((k, i) => (
                    <label key={k} className="flex cursor-pointer items-center gap-1.5 rounded-lg px-3 py-1.5 ring-1 ring-slate-200 has-[:checked]:bg-brand-700 has-[:checked]:text-white has-[:checked]:ring-brand-700">
                      <input type="radio" name="kind" value={k} defaultChecked={i === 0} className="sr-only" /><b>{k}</b> {SESSION_KINDS[k].label}
                    </label>
                  ))}
                </div>
              </fieldset>
              <div className="grid grid-cols-2 gap-3">
                <label className="grid gap-1 text-sm"><span className="font-medium">Scanning open for</span>
                  <select name="minutes" className="input" defaultValue="10">{[5, 10, 15, 20, 30, 60].map((m) => <option key={m} value={m}>{m} min</option>)}</select>
                </label>
                <label className="grid gap-1 text-sm"><span className="font-medium">Room <span className="font-normal text-slate-400">(optional)</span></span>
                  <input name="room" className="input" placeholder="e.g. LH-204" maxLength={40} />
                </label>
              </div>
              <Submit pending="Starting…">Start &amp; show QR</Submit>
            </ActionForm>
          )}
        </Card>
        <Card title="Recent classes" className="lg:col-span-2">
          {d.sessions.length === 0 ? <p className="text-sm text-slate-600">No attendance taken yet.</p> : (
            <div className="overflow-x-auto">
              <table className="w-full">
                <thead><tr><th className="th">When</th><th className="th">Class</th><th className="th">Type</th><th className="th">Present</th><th className="th"></th></tr></thead>
                <tbody className="divide-y divide-slate-100">
                  {d.sessions.map((s) => (
                    <tr key={s.id}>
                      <td className="td whitespace-nowrap">{fmtDate(s.started_at)} <span className="text-slate-500">{time(s.started_at)}</span></td>
                      <td className="td">{s.section} · {s.subject}{isLeader(u.role) && <div className="text-xs text-slate-500">{s.teacher}</div>}</td>
                      <td className="td"><Badge tone="blue">{s.kind}</Badge></td>
                      <td className="td whitespace-nowrap tabular-nums">{s.present}/{s.roster}{s.review > 0 && <> · <Badge tone="amber">{s.review} to review</Badge></>}</td>
                      <td className="td text-right"><Link href={`/app/checkin/${s.id}`} className={s.open ? "btn-primary !py-1" : "btn-ghost !py-1"}>{s.open ? "Live · open" : "View"}</Link></td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </Card>
      </div>
    </>
  );
}
