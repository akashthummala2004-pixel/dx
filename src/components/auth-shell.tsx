import Link from "next/link";
import { Logo, LogoMark } from "@/components/logo";

/** Left-hand brand panel used on sign-in / sign-up / password pages (hidden on phones). */
export function BrandPanel() {
  // A quiet "mastery grid" motif: a class's sub-topics, mostly green, one gap lit in marigold.
  const cells = [3, 3, 2, 3, 3, 1, 3, 2, 3, 3, 3, 2, 0, 3, 3, 2, 3, 3, 3, 1, 3, 3, 2, 3];
  const shade = ["bg-accent-500", "bg-brand-200/40", "bg-brand-200/25", "bg-brand-200/12"];
  return (
    <aside className="relative hidden overflow-hidden bg-brand-800 p-10 text-brand-50 lg:flex lg:flex-col">
      <LogoMark size={420} tone="paper" className="pointer-events-none absolute -bottom-24 -right-28 opacity-[0.06]" />
      <Link href="/"><Logo tone="paper" /></Link>
      <div className="relative mt-auto max-w-md">
        <div className="mb-8 grid w-56 grid-cols-6 gap-1.5">
          {cells.map((c, i) => <span key={i} className={`h-6 rounded ${shade[c]}`} />)}
        </div>
        <p className="font-display text-3xl leading-tight text-white">
          Find the gap on Monday.<br /><span className="text-accent-400">Close it before the exam.</span>
        </p>
        <p className="mt-4 text-sm leading-relaxed text-brand-100/80">
          Assessments from your own textbooks, a clear view of what each class hasn&apos;t understood yet, and a tutor that teaches instead of telling. Built for Indian schools and colleges.
        </p>
      </div>
      <p className="relative mt-10 text-xs text-brand-100/60">Mind Masters AI Solutions Pvt Ltd · Hyderabad</p>
    </aside>
  );
}

export function AuthShell({ title, subtitle, children, wide }: { title: string; subtitle?: React.ReactNode; children: React.ReactNode; wide?: boolean }) {
  return (
    <main className="grid min-h-screen lg:grid-cols-[minmax(0,5fr)_minmax(0,6fr)]">
      <BrandPanel />
      <div className="flex flex-col justify-center px-6 py-10">
        <div className={`mx-auto w-full ${wide ? "max-w-2xl" : "max-w-md"}`}>
          <Link href="/" className="mb-8 inline-block lg:hidden"><Logo /></Link>
          <h1 className="text-3xl font-semibold text-slate-900">{title}</h1>
          {subtitle && <p className="mt-2 text-slate-600">{subtitle}</p>}
          <div className="card mt-6 p-6">{children}</div>
        </div>
      </div>
    </main>
  );
}
