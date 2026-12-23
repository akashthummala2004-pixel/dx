import { Badge } from "@/components/ui";

export function AiBadge({ level, score }: { level: string | null; score: number | null }) {
  if (!level || level === "unknown") return <span className="text-xs text-slate-400" title="Too short to judge">n/a</span>;
  const pct = score == null ? "" : ` ${Math.round(Number(score) * 100)}%`;
  return level === "high" ? <Badge tone="red">Likely AI{pct}</Badge>
    : level === "medium" ? <Badge tone="amber">Possible{pct}</Badge>
    : <Badge tone="green">Human{pct}</Badge>;
}

export function CopyBadge({ similarity, name }: { similarity: number | null; name?: string | null }) {
  const s = Number(similarity ?? 0);
  if (s < 0.25) return <span className="text-xs text-slate-400">–</span>;
  const pct = `${Math.round(s * 100)}%`;
  return <span title={name ? `Overlaps with ${name}` : undefined}><Badge tone={s >= 0.5 ? "red" : "amber"}>{pct}{name ? ` · ${name.split(" ")[0]}` : ""}</Badge></span>;
}
