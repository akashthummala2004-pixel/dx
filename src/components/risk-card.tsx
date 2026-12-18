import Link from "next/link";
import { Badge, Card } from "@/components/ui";
import { RISK_MODEL, RISK_TONE, type StudentRisk } from "@/lib/risk";

/** "Students at risk" early-warning list (high and medium bands only). */
export function RiskCard({ rows, limit = 8, className = "" }: { rows: StudentRisk[]; limit?: number; className?: string }) {
  const flagged = rows.filter((r) => r.band !== "low");
  const high = flagged.filter((r) => r.band === "high").length;
  return (
    <Card className={className}
      title={<span className="flex items-center gap-2">Early warning: students at risk {flagged.length > 0 && <Badge tone={high ? "red" : "amber"}>{flagged.length}</Badge>}</span>}>
      {flagged.length === 0 ? (
        <p className="text-sm text-slate-500">{rows.length ? `No student is currently predicted to fall below the pass mark (${rows.length} with enough test data).` : "Needs at least two scored tests per student before predictions appear."}</p>
      ) : (
        <ul className="divide-y divide-slate-100">
          {flagged.slice(0, limit).map((r) => (
            <li key={r.student_id} className="flex items-start gap-3 py-2">
              <Badge tone={RISK_TONE[r.band]}>{Math.round(r.p * 100)}%</Badge>
              <div className="min-w-0 flex-1 text-sm">
                <Link href={`/app/students/${r.student_id}`} className="font-medium text-brand-700 hover:underline">{r.name}</Link>
                <span className="text-xs text-slate-500"> · {r.section}</span>
                <div className="text-xs text-slate-600">{r.reasons.join(" · ") || "combination of factors"}</div>
              </div>
            </li>
          ))}
        </ul>
      )}
      <p className="mt-2 text-xs text-slate-400">Chance of ending the term below the pass mark, from recent test scores, score trend, absences and failed tests. Model trained on {RISK_MODEL.source} (cross-validated AUC {RISK_MODEL.cvAuc}). Use it to start a conversation, not to label a child.</p>
    </Card>
  );
}
