import Link from "next/link";

/** Tabs to switch between a parent's children; hidden when there is only one. */
export function ChildSwitcher({ kids, active, path }: { kids: { id: string; name: string; section: string }[]; active: string; path: string }) {
  if (kids.length < 2) return null;
  return (
    <div className="no-print mb-4 flex flex-wrap gap-2">
      {kids.map((k) => (
        <Link key={k.id} href={`${path}?child=${k.id}`}
          className={`rounded-full px-3 py-1.5 text-sm font-medium ring-1 ${k.id === active ? "bg-brand-700 text-white ring-brand-700" : "bg-white text-slate-700 ring-slate-200 hover:bg-slate-50"}`}>
          {k.name.split(" ")[0]} <span className="opacity-70">· {k.section}</span>
        </Link>
      ))}
    </div>
  );
}
