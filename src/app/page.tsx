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

const EVERYTHING: [string, string][] = [
  ["Attendance", "Daily registers, photo-of-register scanning, QR check-in for colleges"],
  ["Fees", "Fee structures, online payment, receipts and dues per child"],
  ["Exams & results", "Exam schedules, marks entry, report cards for parents"],
  ["Homework", "Set, collect and auto-check assignments"],
  ["Timetable & calendar", "Class timetables, holidays and school events"],
  ["Parent app", "One feed for notices, marks, absences and messages"],
  ["Leave & messages", "Student leave requests and teacher–parent chat"],
  ["Admissions", "Every enquiry tracked from first call to admission"],
  ["Staff leave & cover", "Teacher leave approvals and substitute planning"],
  ["AI insights", "Topic gaps, early warnings and a study tutor"],
];

const OPS: { id: string; title: string; line: string; points: string[] }[] = [
  {
    id: "attendance",
    title: "Attendance in seconds, not minutes",
    line: "Teachers mark the class on their phone, or take one photo of the paper register and the app reads it.",
    points: [
      "Absent and late students are flagged straight away",
      "Parents see absences in their app the same day",
      "Monthly attendance % per student, class and branch",
    ],
  },
  {
    id: "fees",
    title: "Fees without the follow-up calls",
    line: "Set your fee structure once. Parents see what is due and pay online from their phone.",
    points: [
      "Receipts are generated automatically",
      "Dues list by class, so the office knows who to remind",
      "Parents get every receipt in one place",
    ],
  },
  {
    id: "exams",
    title: "Exams and report cards, done right",
    line: "Plan the exam timetable, enter marks by section, and publish results to parents in one click.",
    points: [
      "Report cards for every student",
      "Topic-wise results show what to re-teach",
      "NEP Holistic Progress Cards from live data",
    ],
  },
  {
    id: "admissions",
    title: "Every enquiry, followed up",
    line: "Record every parent who calls or walks in, set a follow-up date, and track them until admission.",
    points: [
      "A follow-up list each morning, so no parent is forgotten",
      "See which source brings admissions: referral, walk-in, website",
      "Admit in one click: student and parent logins are created",
    ],
  },
  {
    id: "staff-leave",
    title: "A teacher is absent. The class is still covered.",
    line: "Teachers apply for leave on their phone and the principal approves it in one tap.",
    points: [
      "Free teachers are suggested for every period that needs cover",
      "The substitute is notified straight away",
      "Leave balances for every staff member, no registers needed",
    ],
  },
  {
    id: "homework",
    title: "Homework that checks itself",
    line: "Set homework and tests in the app. Objective answers are marked automatically, and teachers review the rest.",
    points: [
      "Flags work that looks AI-written or copied",
      "Marks go straight into each student's progress",
      "Students see what to practise next",
    ],
  },
];

const PARENT_APP = [
  ["Today at school", "Attendance, homework set and marked, test scores"],
  ["Notices & events", "Holidays, circulars and school events in one feed"],
  ["Fees & receipts", "What's due, pay online, download receipts"],
  ["Talk to teachers", "Messages and leave requests, no WhatsApp groups needed"],
];

const STEPS = [
  ["Register your school", "Add your branches, classes and sections."],
  ["Import students & staff", "Upload a spreadsheet. Logins are created for teachers, students and parents."],
  ["Start using it", "Teachers take attendance and run their first quiz the same day."],
];

const FAQ = [
  ["Do teachers need training?", "Very little. If a teacher can use WhatsApp, they can mark attendance and set homework here. Most features are one screen."],
  ["Does it work on phones?", "Yes. It works in any phone browser and can be added to the home screen like an app, for teachers, students and parents."],
  ["Is our school's data safe?", "Each school's data is sealed off at the database level, so no other school can see it. AI requests are sent with zero data retention and are not used to train models."],
  ["Can we use it for a college?", "Yes. Colleges get QR + selfie class check-in, theory/practical/tutorial attendance with the 75% rule, and CO-PO attainment reports."],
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
          <span className="hidden md:block"><a href="#everything" className="btn-ghost">Features</a></span>
          <span className="hidden md:block"><a href="#colleges" className="btn-ghost">Colleges</a></span>
          <span className="hidden md:block"><a href="#faq" className="btn-ghost">FAQ</a></span>
          <Link href="/login" className="btn-ghost">Sign in</Link>
          <span className="hidden sm:block"><Link href="/signup" className="btn-primary">Register</Link></span>
        </nav>
      </header>

      <section className="mx-auto grid max-w-6xl items-center gap-12 px-6 pb-20 pt-10 lg:grid-cols-[1.3fr_1fr]">
        <div>
          <p className="inline-flex items-center gap-2 rounded-full bg-accent-100 px-3 py-1 text-xs font-semibold text-accent-600">
            <span className="h-1.5 w-1.5 rounded-full bg-accent-500" /> AI-first school management · India
          </p>
          <h1 className="mt-5 text-[2.4rem] font-semibold leading-[1.1] text-brand-900 sm:text-5xl lg:text-[3rem] xl:text-[3.3rem]">
            Run your <span className="relative whitespace-nowrap">whole school<svg className="absolute -bottom-2 left-0 w-full" viewBox="0 0 200 12" preserveAspectRatio="none" aria-hidden="true"><path d="M2 9 C 50 2, 120 2, 198 7" stroke="#f4a62a" strokeWidth="5" fill="none" strokeLinecap="round" /></svg></span>
            <br /><span className="text-brand-600">on one app.</span>
          </h1>
          <p className="mt-6 max-w-xl text-lg leading-relaxed text-slate-600">
            Attendance, fees, exams, homework and parent updates, plus an AI that shows every teacher exactly where students need help. An AI-first school management platform for teachers, principals, students and parents.
          </p>
          <div className="mt-8 flex flex-wrap gap-3">
            <Link href="/signup" className="btn-accent px-5 py-3 text-base">Register your school</Link>
            <a href="#everything" className="btn-secondary px-5 py-3 text-base">See what&apos;s included</a>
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

      <section id="everything" className="mx-auto max-w-6xl scroll-mt-6 px-6 pt-20">
        <h2 className="max-w-2xl text-3xl font-semibold text-brand-900 md:text-4xl">Everything your school does, in one place</h2>
        <p className="mt-3 max-w-2xl text-slate-600">No more separate registers, fee books, Excel sheets and WhatsApp groups. One login for each teacher, student and parent.</p>
        <div className="mt-10 grid gap-4 sm:grid-cols-2 lg:grid-cols-5">
          {EVERYTHING.map(([t, d]) => (
            <div key={t} className="card p-5">
              <h3 className="font-semibold text-slate-900">{t}</h3>
              <p className="mt-1.5 text-sm leading-relaxed text-slate-600">{d}</p>
            </div>
          ))}
        </div>
      </section>

      <section className="mx-auto max-w-6xl px-6 pt-20">
        <div className="grid gap-x-12 gap-y-14 md:grid-cols-2">
          {OPS.map((o) => (
            <div key={o.id} id={o.id} className="scroll-mt-6 border-t border-slate-200 pt-8">
              <h3 className="font-display text-2xl font-semibold text-slate-900">{o.title}</h3>
              <p className="mt-2 leading-relaxed text-slate-600">{o.line}</p>
              <ul className="mt-4 grid gap-2 text-sm text-slate-700">
                {o.points.map((pt) => (
                  <li key={pt} className="flex gap-2"><span className="mt-1.5 h-1.5 w-1.5 shrink-0 rounded-full bg-accent-500" />{pt}</li>
                ))}
              </ul>
            </div>
          ))}
        </div>
      </section>

      <section id="parents" className="mx-auto max-w-6xl scroll-mt-6 px-6 pt-20">
        <div className="grid gap-8 rounded-3xl bg-brand-100/50 p-8 md:p-12 lg:grid-cols-[1fr_1.4fr]">
          <div>
            <h2 className="text-3xl font-semibold text-brand-900">One app for every parent</h2>
            <p className="mt-3 leading-relaxed text-slate-600">Parents open one feed and see everything about their child: no calls to the office, no lost circulars. Weekly updates can also go out on WhatsApp in Telugu, Hindi, Tamil, Kannada, Marathi or English.</p>
          </div>
          <div className="grid gap-4 sm:grid-cols-2">
            {PARENT_APP.map(([t, d]) => (
              <div key={t} className="card p-5">
                <h3 className="font-semibold text-slate-900">{t}</h3>
                <p className="mt-1.5 text-sm text-slate-600">{d}</p>
              </div>
            ))}
          </div>
        </div>
      </section>

      <section id="who" className="mx-auto max-w-6xl px-6 py-20">
        <h2 className="max-w-2xl text-3xl font-semibold text-brand-900 md:text-4xl">And an AI that helps every teacher, leader and student</h2>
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

      <section id="colleges" className="mx-auto max-w-6xl scroll-mt-6 px-6 pb-20">
        <div className="grid gap-8 border-t border-slate-200 pt-12 lg:grid-cols-[16rem_1fr]">
          <div>
            <h2 className="font-display text-2xl font-semibold text-slate-900">Built for colleges too</h2>
            <p className="mt-1 text-slate-600">Attendance the way colleges actually run it.</p>
          </div>
          <div className="grid gap-6 sm:grid-cols-3">
            {[
              ["QR + selfie check-in", "The lecturer shows a QR on the projector. Students take a selfie and scan it. The code changes every 15 seconds, and location is checked."],
              ["TR, PR and TU tracked", "Theory, practical and tutorial attendance per subject, with the 75% rule and how many classes a student can still miss."],
              ["Reports for NBA/NAAC", "Section-wise attendance reports, CSV exports and CO-PO attainment from live marks."],
            ].map(([t, d]) => (
              <div key={t}>
                <h3 className="font-semibold text-slate-900">{t}</h3>
                <p className="mt-1.5 text-sm leading-relaxed text-slate-600">{d}</p>
              </div>
            ))}
          </div>
        </div>
      </section>

      <section id="data" className="border-y border-slate-200 bg-white">
        <div className="mx-auto grid max-w-6xl gap-8 px-6 py-16 lg:grid-cols-[1fr_1.6fr]">
          <h2 className="text-3xl font-semibold text-brand-900">Your data stays yours</h2>
          <div className="grid gap-6 sm:grid-cols-3">
            {[
              ["Sealed per school", "Each institution's data is separated inside the database itself, not just hidden on screen."],
              ["Right people, right data", "Teachers see their classes, parents see only their own child, leaders see their branches."],
              ["Private AI", "AI requests use zero data retention and are never used to train models."],
            ].map(([t, d]) => (
              <div key={t}>
                <h3 className="font-semibold text-slate-900">{t}</h3>
                <p className="mt-1.5 text-sm leading-relaxed text-slate-600">{d}</p>
              </div>
            ))}
          </div>
        </div>
      </section>

      <section className="mx-auto max-w-6xl px-6 py-20">
        <h2 className="text-3xl font-semibold text-brand-900 md:text-4xl">Up and running in a day</h2>
        <ol className="mt-10 grid gap-6 md:grid-cols-3">
          {STEPS.map(([t, d], i) => (
            <li key={t} className="card p-6">
              <div className="font-display text-sm font-semibold text-accent-600">Step {i + 1}</div>
              <h3 className="mt-1 font-semibold text-slate-900">{t}</h3>
              <p className="mt-1.5 text-sm leading-relaxed text-slate-600">{d}</p>
            </li>
          ))}
        </ol>
      </section>

      <section id="faq" className="mx-auto max-w-3xl scroll-mt-6 px-6 pb-20">
        <h2 className="text-3xl font-semibold text-brand-900">Questions schools ask</h2>
        <div className="mt-8 divide-y divide-slate-200 border-y border-slate-200">
          {FAQ.map(([q, a]) => (
            <details key={q} className="group py-4">
              <summary className="flex cursor-pointer list-none items-center justify-between gap-4 font-semibold text-slate-900">
                {q}<span className="text-accent-600 transition group-open:rotate-45">+</span>
              </summary>
              <p className="mt-2 text-sm leading-relaxed text-slate-600">{a}</p>
            </details>
          ))}
        </div>
      </section>

      <section className="mx-auto mb-20 max-w-6xl px-6">
        <div className="relative overflow-hidden rounded-3xl bg-brand-800 px-8 py-12 text-center md:px-16">
          <LogoMark size={360} tone="paper" className="pointer-events-none absolute -left-24 -top-24 opacity-[0.06]" />
          <h2 className="relative text-3xl font-semibold text-white">Ready to run your school on one app?</h2>
          <p className="relative mx-auto mt-3 max-w-xl text-brand-100/80">Register in a few minutes, import your students from a spreadsheet, and start taking attendance today.</p>
          <Link href="/signup" className="btn-accent relative mt-6 px-6 py-3 text-base">Register your school</Link>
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
