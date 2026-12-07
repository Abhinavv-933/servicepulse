import type { UsageResponse } from "../../lib/usage";
import { count, dateRange, shortDate } from "./format";

const issueLabels: Record<UsageResponse["qualityIssues"][number]["kind"], string> = {
  duplicate: "Exact duplicate excluded",
  "conflicting-record": "Conflicting record excluded",
  "missing-latency": "Latency unavailable",
  "negative-cost": "Negative cost flagged",
};

export function DataQuality({ overview }: { overview: UsageResponse }) {
  const { totals: { coverage }, windows, qualityIssues } = overview;
  const excluded = qualityIssues.reduce(
    (sum, issue) => sum + (issue.kind === "duplicate" || issue.kind === "conflicting-record" ? issue.count : 0), 0,
  );
  const anomalies = qualityIssues.reduce((sum, issue) => sum + (issue.kind === "negative-cost" ? issue.count : 0), 0);
  const missingDays = coverage.expectedServiceDays - coverage.observedServiceDays;
  const stats = [
    { label: "Dataset coverage", value: `${count(coverage.observedServiceDays)} / ${count(coverage.expectedServiceDays)}`, note: `Service-days · ${count(missingDays)} missing` },
    { label: "Excluded records", value: count(excluded), note: "Duplicates and conflicts" },
    { label: "Missing latency", value: count(coverage.observedServiceDays - coverage.latencyServiceDays), note: "Among reported service-days" },
    { label: "Flagged anomalies", value: count(anomalies), note: "Negative cost values" },
  ];

  return (
    <section aria-labelledby="quality-heading" className="surface px-4 py-4 sm:px-5">
      <div className="mb-4">
        <h2 id="quality-heading" className="text-base font-bold tracking-tight">Data quality</h2>
        <p className="mt-0.5 text-xs text-muted">Full dataset · All services · {dateRange(windows.history)}</p>
      </div>
      <dl className="grid grid-cols-2 gap-2 lg:grid-cols-4">
        {stats.map(({ label, value, note }) => (
          <div key={label} className="rounded-lg border border-line/80 bg-slate-50/80 px-3 py-2.5">
            <dt className="text-xs font-semibold text-muted">{label}</dt>
            <dd className="mt-1 text-lg font-bold tabular-nums">{value}</dd>
            <dd className="mt-0.5 text-xs text-muted">{note}</dd>
          </div>
        ))}
      </dl>
      {qualityIssues.length > 0 && (
        <details className="mt-3 border-t border-line pt-2">
          <summary className="py-1 text-sm font-semibold text-accent">View data-quality notes</summary>
          <ul className="mt-2 space-y-1 pb-1 text-sm text-muted">
            {qualityIssues.map(({ date, service, region, kind, count }) => (
              <li key={`${date}-${service}-${region}-${kind}`}>
                {shortDate(date)} · {service} · {issueLabels[kind]}{count > 1 && ` × ${count}`}
              </li>
            ))}
          </ul>
        </details>
      )}
    </section>
  );
}
