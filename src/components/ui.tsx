import Link from "next/link";
import { marked } from "marked";
import { masteryColor } from "@/lib/analytics";

export function PageHeader({ title, subtitle, actions }: { title: string; subtitle?: React.ReactNode; actions?: React.ReactNode }) {
  return (
    <div className="mb-6 flex flex-wrap items-end justify-between gap-3">
      <div>
        <h1 className="text-2xl font-bold tracking-tight text-slate-900">{title}</h1>
        {subtitle && <p className="mt-1 text-sm text-slate-600">{subtitle}</p>}
      </div>
      {actions && <div className="no-print flex flex-wrap gap-2">{actions}</div>}
    </div>
  );
}

export function Card({ title, actions, children, className = "" }: { title?: React.ReactNode; actions?: React.ReactNode; children: React.ReactNode; className?: string }) {
  return (
    <section className={`card min-w-0 ${className}`}>
      {(title || actions) && (
        <div className="flex items-center justify-between gap-3 border-b border-slate-100 px-4 py-3">
          <h2 className="font-semibold text-slate-900">{title}</h2>
          {actions}
        </div>
      )}
      <div className="p-4">{children}</div>
    </section>
  );
}

export function Stat({ label, value, hint, tone = "default" }: { label: string; value: React.ReactNode; hint?: React.ReactNode; tone?: "default" | "good" | "warn" | "bad" }) {
  const t = { default: "text-slate-900", good: "text-emerald-700", warn: "text-amber-700", bad: "text-red-700" }[tone];
  return (
    <div className="card px-4 py-3">
      <div className="text-xs font-semibold uppercase tracking-wide text-slate-500">{label}</div>
      <div className={`mt-1 text-2xl font-bold tabular-nums ${t}`}>{value}</div>
      {hint && <div className="mt-0.5 text-xs text-slate-500">{hint}</div>}
    </div>
  );
}

const BADGE = {
  slate: "bg-slate-100 text-slate-700",
  blue: "bg-brand-50 text-brand-700",
  green: "bg-emerald-50 text-emerald-700",
  amber: "bg-amber-50 text-amber-800",
  red: "bg-red-50 text-red-700",
  purple: "bg-violet-50 text-violet-700",
};
export function Badge({ children, tone = "slate" }: { children: React.ReactNode; tone?: keyof typeof BADGE }) {
  return <span className={`inline-flex items-center rounded-md px-1.5 py-0.5 text-xs font-medium ${BADGE[tone]}`}>{children}</span>;
}

export const BLOOM_TONE: Record<string, keyof typeof BADGE> = {
  remember: "slate", understand: "blue", apply: "green", analyze: "amber", evaluate: "purple", create: "red",
};

export function Empty({ title, children }: { title: string; children?: React.ReactNode }) {
  return (
    <div className="rounded-xl border border-dashed border-slate-300 bg-white px-6 py-10 text-center">
      <div className="font-semibold text-slate-800">{title}</div>
      {children && <div className="mt-1 text-sm text-slate-600">{children}</div>}
    </div>
  );
}

export function Notice({ children, tone = "blue" }: { children: React.ReactNode; tone?: "blue" | "amber" | "green" | "red" }) {
  const c = {
    blue: "border-brand-100 bg-brand-50 text-brand-900",
    amber: "border-amber-200 bg-amber-50 text-amber-900",
    green: "border-emerald-200 bg-emerald-50 text-emerald-900",
    red: "border-red-200 bg-red-50 text-red-900",
  }[tone];
  return <div className={`rounded-lg border px-3 py-2 text-sm ${c}`}>{children}</div>;
}

export function MasteryCell({ value, title, label }: { value: number | null; title?: string; label?: string }) {
  return (
    <div title={title} className={`flex h-9 min-w-11 items-center justify-center rounded-md text-xs font-semibold tabular-nums ${masteryColor(value)}`}>
      {value == null ? "–" : (label ?? `${value}`)}
    </div>
  );
}

export function Legend() {
  const steps: [string, number | null][] = [["< 40", 30], ["40–54", 50], ["55–69", 60], ["70–84", 80], ["85+", 90], ["no data", null]];
  return (
    <div className="flex flex-wrap items-center gap-2 text-xs text-slate-600">
      <span className="font-medium">Mastery %</span>
      {steps.map(([l, v]) => (
        <span key={l} className="flex items-center gap-1">
          <span className={`inline-block h-3 w-5 rounded ${masteryColor(v)}`} /> {l}
        </span>
      ))}
    </div>
  );
}

export function Markdown({ text }: { text: string }) {
  // Content is produced by our own AI pipeline; marked escapes nothing by default, so strip raw HTML tags.
  const html = marked.parse(text.replace(/<\/?(script|iframe|style|object|embed)[^>]*>/gi, ""), { async: false }) as string;
  return <div className="prose-mm" dangerouslySetInnerHTML={{ __html: html }} />;
}

export function Tabs({ items, active }: { items: { href: string; label: string; key: string }[]; active: string }) {
  return (
    <div className="no-print mb-4 flex flex-wrap gap-1 border-b border-slate-200">
      {items.map((i) => (
        <Link key={i.key} href={i.href}
          className={`-mb-px border-b-2 px-3 py-2 text-sm font-medium ${i.key === active ? "border-brand-600 text-brand-700" : "border-transparent text-slate-600 hover:text-slate-900"}`}>
          {i.label}
        </Link>
      ))}
    </div>
  );
}

export const inr = (n: number) => "₹" + Math.round(n).toLocaleString("en-IN");
export const pct = (n: number | null | undefined) => (n == null ? "–" : `${n}%`);
export const fmtDate = (d: string | Date | null | undefined) =>
  d ? new Date(d).toLocaleDateString("en-IN", { day: "numeric", month: "short", year: "numeric" }) : "–";
