import Link from "next/link";

const FEATURES = [
  ["PDF → Assessment engine", "Upload a textbook chapter or worksheet. Get board-aligned MCQs, true/false and short answers tagged by Bloom's level, topic and CO, ready to publish and auto-grade."],
  ["Knowledge-gap heatmaps", "See exactly which sub-topics each section and student is weak in, before the exam, with revision alerts for the next class."],
  ["Socratic AI tutor", "Hints and guiding questions, never answer dumps. Every chat is visible to the teacher, with safety filters for minors."],
  ["Zero-prompt teacher co-pilot", "One click for lesson plans, differentiated worksheets, rubrics, slide outlines and remedial plans, aligned to the syllabus."],
  ["Head-office drill-down", "Group → branch / department → section → student: mastery, attendance, syllabus completion and fee-recovery risk in one view."],
  ["Bilingual parent nudges", "Weekly progress and absence alerts on WhatsApp in Telugu, Hindi and more, alongside English."],
  ["Compliance co-pilot", "CO-PO attainment for NBA/NAAC, Holistic Progress Cards for NEP 2020 and UDISE+ summaries, generated from live data."],
  ["Data isolation by design", "Postgres row-level security per institution and per learner, PII redaction before AI calls, and no training on your data."],
];

export default function Home() {
  return (
    <main>
      <header className="mx-auto flex max-w-6xl items-center justify-between px-6 py-5">
        <div className="flex items-center gap-2 font-bold">
          <span className="grid h-8 w-8 place-items-center rounded-lg bg-brand-600 text-white">M</span> Mind Masters
        </div>
        <div className="flex gap-2"><Link href="/login" className="btn-ghost">Sign in</Link><Link href="/signup" className="btn-primary">Register your institution</Link></div>
      </header>
      <section className="mx-auto max-w-6xl px-6 pb-10 pt-12">
        <p className="text-sm font-semibold uppercase tracking-wider text-brand-700">For Indian schools & colleges</p>
        <h1 className="mt-2 max-w-3xl text-4xl font-bold tracking-tight md:text-5xl">
          Turn every PDF into an assessment, and every assessment into a fix before the exam.
        </h1>
        <p className="mt-4 max-w-2xl text-lg text-slate-600">
          An AI-first academic platform that saves teachers 5–10 hours a week and shows leaders exactly where learning is slipping, from head office down to a single student.
        </p>
        <div className="mt-6 flex gap-3">
          <Link href="/signup" className="btn-primary px-5 py-2.5">Get started</Link>
          <a href="#features" className="btn-secondary px-5 py-2.5">See features</a>
        </div>
      </section>
      <section id="features" className="mx-auto grid max-w-6xl gap-4 px-6 pb-16 sm:grid-cols-2 lg:grid-cols-4">
        {FEATURES.map(([t, d]) => (
          <div key={t} className="card p-5">
            <h3 className="font-semibold">{t}</h3>
            <p className="mt-2 text-sm text-slate-600">{d}</p>
          </div>
        ))}
      </section>
      <footer className="border-t border-slate-200 py-6 text-center text-sm text-slate-500">
        Mind Masters AI Solutions Pvt Ltd · mindmastersai.services
      </footer>
    </main>
  );
}
