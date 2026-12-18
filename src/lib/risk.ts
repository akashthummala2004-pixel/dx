import "server-only";
import type { Tx } from "./db";

/**
 * Early-warning model: probability that a student ends the term below the pass mark.
 *
 * Logistic regression trained on the UCI "Student Performance" data (Cortez & Silva, 2008;
 * 395 secondary-school maths students, CC BY 4.0; target = final grade < 10/20).
 * Only signals this platform also records are used, translated to platform units:
 *   score    – average % on recent tests        (dataset: mean of term grades G1, G2)
 *   trend    – change in % between earlier and later tests (dataset: G2 − G1)
 *   absence  – % of school days absent           (dataset: absences / 180 days)
 *   failures – tests scored below 40%, max 3     (dataset: past class failures)
 * 5-fold cross-validated AUC 0.96, accuracy 0.88 on the source data. A version without test
 * scores reached only AUC 0.59, so students with fewer than two scored tests get no score
 * rather than a guess. Treat the output as a prompt for a teacher conversation, not a verdict,
 * and re-fit on the school's own results once a term of data exists.
 */
export const RISK_MODEL = {
  source: "UCI Student Performance (student-mat.csv)",
  cvAuc: 0.959,
  mean: { score: 54.057, trend: -0.9747, absence: 3.1716, failures: 0.3342 },
  sd: { score: 17.0158, trend: 9.8469, absence: 4.4405, failures: 0.7427 },
  weight: { score: -1.6215, trend: -0.3535, absence: 0.1365, failures: 0.2477 },
  bias: -1.0718,
} as const;

type Feature = keyof typeof RISK_MODEL.weight;
export interface RiskFeatures { score: number; trend: number; absence: number; failures: number }
export type RiskBand = "high" | "medium" | "low";
export interface Risk { p: number; band: RiskBand; reasons: string[] }

export function scoreRisk(f: RiskFeatures): Risk {
  const m = RISK_MODEL;
  const contrib = (Object.keys(m.weight) as Feature[]).map((k) => ({ k, v: m.weight[k] * ((f[k] - m.mean[k]) / m.sd[k]) }));
  const p = 1 / (1 + Math.exp(-(m.bias + contrib.reduce((s, c) => s + c.v, 0))));
  const why: Record<Feature, string> = {
    score: `average test score ${Math.round(f.score)}%`,
    trend: `scores falling (${Math.round(f.trend)} pts)`,
    absence: `absent ${Math.round(f.absence)}% of days`,
    failures: `${f.failures} test${f.failures === 1 ? "" : "s"} below 40%`,
  };
  const reasons = contrib
    .filter((c) => c.v > 0.05 && (c.k !== "trend" || f.trend < -3) && (c.k !== "failures" || f.failures > 0))
    .sort((a, b) => b.v - a.v)
    .map((c) => why[c.k]);
  return { p, band: p >= 0.6 ? "high" : p >= 0.35 ? "medium" : "low", reasons };
}

export interface StudentRisk extends Risk {
  student_id: string; name: string; section: string; section_id: string; tests: number; features: RiskFeatures;
}

/** Risk for every student in the given sections who has at least two scored tests in the last 120 days. */
export async function riskFor(tx: Tx, sectionIds: string[]): Promise<StudentRisk[]> {
  if (!sectionIds.length) return [];
  const rows = await tx.q<{ student_id: string; name: string; section: string; section_id: string; tests: number; score: number; trend: number | null; failures: number; absence: number | null }>(
    `with t as (
       select a.student_id, 100.0 * a.score / a.max_score as pct,
              row_number() over (partition by a.student_id order by a.submitted_at desc) as rn,
              count(*) over (partition by a.student_id) as n
       from attempts a join student_profiles sp on sp.user_id = a.student_id
       where sp.section_id = any($1::uuid[]) and a.submitted_at >= now() - interval '120 days' and a.max_score > 0
     ),
     agg as (
       select student_id, count(*)::int as tests, avg(pct)::float as score,
              case when max(n) >= 2 then (avg(pct) filter (where rn <= greatest(1, n / 2)) - avg(pct) filter (where rn > greatest(1, n / 2)))::float end as trend,
              least(3, count(*) filter (where pct < 40))::int as failures
       from t group by student_id
     ),
     att as (
       select student_id, (100.0 * count(*) filter (where status = 'absent') / nullif(count(*), 0))::float as absence
       from attendance where date >= current_date - 90 and section_id = any($1::uuid[]) group by student_id
     )
     select u.id as student_id, u.name, s.grade || ' ' || s.name as section, s.id as section_id,
            agg.tests, agg.score, agg.trend, agg.failures, att.absence
     from agg join users u on u.id = agg.student_id and u.active
     join student_profiles sp on sp.user_id = u.id join sections s on s.id = sp.section_id
     left join att on att.student_id = u.id
     where agg.tests >= 2`,
    [sectionIds],
  );
  return rows
    .map((r) => {
      const features = { score: Number(r.score), trend: Number(r.trend ?? 0), absence: Number(r.absence ?? 0), failures: Number(r.failures) };
      return { ...r, features, ...scoreRisk(features) };
    })
    .sort((a, b) => b.p - a.p);
}

export const RISK_TONE: Record<RiskBand, "red" | "amber" | "green"> = { high: "red", medium: "amber", low: "green" };
