import Link from "next/link";
import { Logo, LogoMark } from "@/components/logo";

const AUDIENCES = [
  {
    who: "Teachers",
    line: "Less paperwork, more teaching.",
    items: [
      ["Textbook to test in a minute", "Upload a chapter PDF, a photo of a page, or pick from 18,000+ built-in NCERT questions. Every question is tagged by topic, Bloom's level and difficulty."],
      ["Know who's lost before the exam", "A colour map of every sub-topic for every student, plus a list of what to revise before the next class."],
      ["Plans and worksheets on one click", "Lesson plans, remedial plans, rubrics and worksheets written from your own syllabus."],
    ],
  },
  {
    who: "Principals & management",
    line: "Every branch on one screen.",
    items: [
      ["Group → branch → section → student", "Mastery, attendance, syllabus coverage, engagement and fee dues, with one click to drill down."],
      ["Early warning", "Students likely to fall below the pass mark are flagged weeks ahead, with the reasons, so a teacher can step in."],
      ["Compliance without the late nights", "CO-PO attainment for NBA/NAAC, NEP Holistic Progress Cards and UDISE+ summaries from live data."],
    ],
  },
  {
    who: "Students & parents",
    line: "Help at home, in their language.",
    items: [
      ["A tutor that teaches, not tells", "Hints and questions grounded in the NCERT textbook, never ready answers. Teachers can read every chat."],
      ["Practice that finds the weak spot", "Each practice set starts with the topic the student finds hardest."],
      ["Parents stay in the loop", "Weekly progress, absences, notices and fee reminders on WhatsApp in Telugu, Hindi, Tamil, Kannada, Marathi or English."],
    ],
  },
];

const HEAT: [string, number[]][] = [
  ["Rational numbers", [92, 88, 76, 95, 81]],
  ["Linear equations", [71, 64, 58, 77, 69]],
  ["Squares & roots", [44, 38, 52, 31, 47]],
  ["Cubes & cube roots", [83, 79, 61, 88, 72]],
];
const cell = (v: number) => (v >= 75 ? "bg-emerald-500/80" : v >= 60 ? "bg-emerald-300/80" : v >= 50 ? "bg-accent-300" : "bg-red-400/80");

export default function Home() {
  return (
    <main className="overflow-x-hidden">
      <header className="mx-auto flex max-w-6xl items-center justify-between px-6 py-5">
        <Link href="/" className="shrink-0"><Logo /></Link>
        <nav className="flex items-center gap-1 whitespace-nowrap sm:gap-2">
          <span className="hidden sm:block"><a href="#who" className="btn-ghost">Features</a></span>
          <Link href="/login" className="btn-ghost">Sign in</Link>
          <span className="hidden sm:block"><Link href="/signup" className="btn-primary">Register</Link></span>
        </nav>
      </header>

      <section className="mx-auto grid max-w-6xl items-center gap-12 px-6 pb-20 pt-10 lg:grid-cols-[1.3fr_1fr]">
        <div>
          <p className="inline-flex items-center gap-2 rounded-full bg-accent-100 px-3 py-1 text-xs font-semibold text-accent-600">
            <span className="h-1.5 w-1.5 rounded-full bg-accent-500" /> For Indian schools & colleges
          </p>
          <h1 className="mt-5 text-[2.4rem] font-semibold leading-[1.1] text-brand-900 sm:text-5xl lg:text-[3rem] xl:text-[3.3rem]">
            Find <span className="relative whitespace-nowrap">the gap<svg className="absolute -bottom-2 left-0 w-full" viewBox="0 0 200 12" preserveAspectRatio="none" aria-hidden="true"><path d="M2 9 C 50 2, 120 2, 198 7" stroke="#f4a62a" strokeWidth="5" fill="none" strokeLinecap="round" /></svg></span> on Monday.
            <br /><span className="text-brand-600">Close it before the exam.</span>
          </h1>
          <p className="mt-6 max-w-xl text-lg leading-relaxed text-slate-600">
            Mind Masters turns your textbooks into tests, shows exactly which topics each class hasn&apos;t understood yet, and gives every student a patient tutor. One platform for teachers, leaders, students and parents.
          </p>
          <div className="mt-8 flex flex-wrap gap-3">
            <Link href="/signup" className="btn-accent px-5 py-3 text-base">Register your institution</Link>
            <Link href="/login" className="btn-secondary px-5 py-3 text-base">Sign in</Link>
          </div>
          <p className="mt-6 text-sm text-slate-500">CBSE · ICSE · State Boards · Autonomous colleges &nbsp;·&nbsp; English, తెలుగు, हिंदी and more</p>
        </div>

        {/* product preview, drawn in markup */}
        <div className="relative mb-12 lg:mb-0">
          <div className="absolute -inset-6 -z-10 rounded-[2rem] bg-brand-100/50" />
          <div className="card rotate-[0.6deg] p-5 shadow-xl shadow-brand-900/5">
            <div className="flex items-center justify-between">
              <div>
                <div className="font-display text-lg font-semibold text-slate-900">Class 8 A · Mathematics</div>
                <div className="text-xs text-slate-500">Gap heatmap · this week</div>
              </div>
              <span className="rounded-md bg-red-50 px-2 py-0.5 text-xs font-semibold text-red-700">1 alert</span>
            </div>
            <div className="mt-4 grid gap-1.5">
              {HEAT.map(([topic, vals]) => (
                <div key={topic} className="grid grid-cols-[8.5rem_repeat(5,minmax(0,1fr))] items-center gap-1.5">
                  <span className="truncate text-xs text-slate-600">{topic}</span>
                  {vals.map((v, i) => <span key={i} className={`grid h-7 place-items-center rounded text-[10px] font-semibold text-slate-900/70 ${cell(v)}`}>{v}</span>)}
                </div>
              ))}
            </div>
            <div className="mt-4 rounded-lg border-l-4 border-accent-500 bg-accent-100/60 px-3 py-2 text-sm">
              <b className="text-slate-900">Revise before Thursday:</b> <span className="text-slate-700">Squares &amp; roots, 19 of 28 students below 50%.</span>
            </div>
          </div>
          <div className="card absolute -bottom-16 -right-3 hidden w-64 -rotate-2 p-3 text-sm shadow-lg sm:block">
            <div className="text-xs font-semibold text-emerald-700">WhatsApp · to Ravi garu</div>
            <p className="mt-1 text-slate-700">సాయి ఈ వారం 3 క్విజ్‌లు పూర్తి చేశాడు. వర్గమూలాలు మళ్లీ సాధన చేయాలి.</p>
          </div>
        </div>
      </section>

      <section className="border-y border-slate-200 bg-white">
        <div className="mx-auto grid max-w-6xl gap-6 px-6 py-8 text-center sm:grid-cols-3">
          {[["18,000+", "NCERT questions built in, classes 9–12"], ["6", "Indian languages for parent messages"], ["1 school = 1 vault", "Each institution's data is sealed off at the database level"]].map(([n, t]) => (
            <div key={n}><div className="font-display text-3xl font-semibold text-brand-700">{n}</div><div className="mt-1 text-sm text-slate-600">{t}</div></div>
          ))}
        </div>
      </section>

      <section id="who" className="mx-auto max-w-6xl px-6 py-20">
        <h2 className="max-w-2xl text-3xl font-semibold text-brand-900 md:text-4xl">Built around the people who use it every day</h2>
        <div className="mt-12 grid gap-12">
          {AUDIENCES.map((a, k) => (
            <div key={a.who} className="grid gap-6 border-t border-slate-200 pt-8 lg:grid-cols-[16rem_1fr]">
              <div>
                <div className="font-display text-sm font-semibold text-accent-600">0{k + 1}</div>
                <h3 className="font-display text-2xl font-semibold text-slate-900">{a.who}</h3>
                <p className="mt-1 text-slate-600">{a.line}</p>
              </div>
              <div className="grid gap-6 sm:grid-cols-3">
                {a.items.map(([t, d]) => (
                  <div key={t}>
                    <h4 className="font-semibold text-slate-900">{t}</h4>
                    <p className="mt-1.5 text-sm leading-relaxed text-slate-600">{d}</p>
                  </div>
                ))}
              </div>
            </div>
          ))}
        </div>
      </section>

      <section className="mx-auto mb-20 max-w-6xl px-6">
        <div className="relative overflow-hidden rounded-3xl bg-brand-800 px-8 py-12 text-center md:px-16">
          <LogoMark size={360} tone="paper" className="pointer-events-none absolute -left-24 -top-24 opacity-[0.06]" />
          <h2 className="relative text-3xl font-semibold text-white">Set up your school in an afternoon</h2>
          <p className="relative mx-auto mt-3 max-w-xl text-brand-100/80">Register, import your students from a spreadsheet, and your teachers can run their first quiz the same day.</p>
          <Link href="/signup" className="btn-accent relative mt-6 px-6 py-3 text-base">Get started</Link>
        </div>
      </section>

      <footer className="border-t border-slate-200">
        <div className="mx-auto flex max-w-6xl flex-wrap items-center justify-between gap-4 px-6 py-6 text-sm text-slate-500">
          <Logo />
          <span>Mind Masters AI Solutions Pvt Ltd · mindmastersai.services</span>
        </div>
      </footer>
    </main>
  );
}
