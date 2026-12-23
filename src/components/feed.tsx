import Link from "next/link";
import { FEED_KINDS, type FeedItem } from "@/lib/feed";

export const FEED_FILTERS = [
  ["all", "All"],
  ["academics", "Studies"],
  ["attendance", "Attendance"],
  ["school", "School"],
  ["messages", "Messages"],
] as const;

const TONE = { good: "bg-emerald-50 text-emerald-800", warn: "bg-amber-50 text-amber-900", bad: "bg-red-50 text-red-800" };

/** Bodies may hold markdown; the card is itself a link, so show plain text (no nested links). */
const plain = (t: string) => t.replace(/\[([^\]]+)\]\([^)]*\)/g, "$1").replace(/[*_`#>]+/g, "").trim();

function when(at: string) {
  const d = new Date(at), now = new Date();
  const mins = Math.round((now.getTime() - d.getTime()) / 60000);
  if (mins < 1) return "just now";
  if (mins < 60) return `${mins} min ago`;
  if (mins < 60 * 24 && d.getDate() === now.getDate()) return `${Math.round(mins / 60)} h ago`;
  const y = new Date(now); y.setDate(now.getDate() - 1);
  if (d.toDateString() === y.toDateString()) return "yesterday";
  return d.toLocaleDateString("en-IN", { day: "numeric", month: "short" });
}

export function Feed({ items, filter, base = "/app" }: { items: FeedItem[]; filter: string; base?: string }) {
  const shown = filter === "all" ? items : items.filter((i) => FEED_KINDS[i.kind].group === filter);
  return (
    <div>
      <div className="mb-3 flex gap-1.5 overflow-x-auto pb-1">
        {FEED_FILTERS.map(([k, l]) => (
          <Link key={k} href={k === "all" ? base : `${base}?feed=${k}`} scroll={false}
            className={`shrink-0 rounded-full px-3 py-1 text-xs font-medium ring-1 ${filter === k ? "bg-brand-700 text-white ring-brand-700" : "bg-white text-slate-700 ring-slate-200 hover:bg-slate-50"}`}>
            {l}
          </Link>
        ))}
      </div>
      {shown.length === 0 ? (
        <p className="rounded-xl border border-dashed border-slate-200 px-4 py-8 text-center text-sm text-slate-500">Nothing here in the last few weeks.</p>
      ) : (
        <ol className="grid gap-3">
          {shown.map((i) => {
            const k = FEED_KINDS[i.kind];
            const inner = (
              <>
                <div className="flex items-start gap-3">
                  <span className="grid h-9 w-9 shrink-0 place-items-center rounded-full bg-slate-100 text-base" aria-hidden>{k.icon}</span>
                  <div className="min-w-0 flex-1">
                    <div className="flex flex-wrap items-center gap-x-2 text-xs text-slate-500">
                      <span className="font-semibold uppercase tracking-wide">{k.label}</span><span>·</span><time dateTime={i.at}>{when(i.at)}</time>
                    </div>
                    <div className="mt-0.5 font-medium leading-snug">{i.title}</div>
                    {i.meta && <div className={`mt-1 inline-block rounded px-1.5 py-0.5 text-xs ${i.tone ? TONE[i.tone] : "text-slate-600"}`}>{i.meta}</div>}
                    {i.body && <div className="mt-1.5 line-clamp-4 text-sm text-slate-700">{plain(i.body)}</div>}
                  </div>
                </div>
              </>
            );
            return (
              <li key={i.id} className="card min-w-0 px-4 py-3">
                {i.href ? <Link href={i.href} className="block hover:opacity-90">{inner}</Link> : inner}
              </li>
            );
          })}
        </ol>
      )}
    </div>
  );
}
