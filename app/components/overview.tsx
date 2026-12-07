import type { ReactNode } from "react";
import type { UsageResponse } from "../../lib/usage";
import { changeText, count, isTinyChange, milliseconds, rate } from "./format";

type Summary = UsageResponse["summaries"][number];

function Delta({ value, unit = "" }: { value: number | null; unit?: "" | " pp" | " ms" }) {
  if (value === null) return <span className="text-muted"><span aria-hidden="true">—</span><span className="sr-only">Comparison unavailable</span></span>;
  const tone = value > 0 ? "text-worsening" : value < 0 ? "text-improving" : "text-muted";
  const spokenUnit = unit === " pp" ? " percentage points" : unit === " ms" ? " milliseconds" : "";
  const direction = value > 0 ? "Increase" : "Decrease";
  const magnitude = isTinyChange(value) ? "less than 0.01" : count(Math.abs(value));
  return (
    <span className={`whitespace-nowrap font-semibold tabular-nums ${tone}`}>
      <span aria-hidden="true">{changeText(value, unit)}</span>
      <span className="sr-only">{value === 0 ? "No change" : `${direction} of ${magnitude}${spokenUnit}`}</span>
    </span>
  );
}

function matchedValues(latest: number | null, prior: number | null, format: (value: number) => string) {
  return latest === null || prior === null
    ? "Matched comparison unavailable"
    : `${format(latest)} vs ${format(prior)} prior · matched`;
}

function matchedRates({ latest, previous, change }: UsageResponse["totals"]["comparison"]) {
  const decimals = change.errorRatePp !== null && isTinyChange(change.errorRatePp) ? 4 : 2;
  return matchedValues(latest.errorRatePct, previous.errorRatePct, (value) => rate(value, decimals));
}

function Metric({
  label, value, comparison, delta, icon, wideOnMobile,
}: { label: string; value: string; comparison: ReactNode; delta?: ReactNode; icon: string; wideOnMobile?: boolean }) {
  return (
    <div className={`surface flex min-w-0 flex-col gap-2 px-4 py-3.5 sm:px-6 sm:py-5 ${wideOnMobile ? "col-span-2 sm:col-span-1" : ""}`}>
      <div className="flex items-center justify-between gap-2">
        <h2 className="text-sm font-semibold text-muted">{label}</h2>
        <span aria-hidden="true" className="hidden size-8 shrink-0 place-content-center rounded-lg bg-accent-soft text-sm font-bold text-accent sm:grid">
          {icon}
        </span>
      </div>
      <p className="truncate text-[clamp(1.75rem,3vw,2.35rem)] leading-none font-bold tracking-tight tabular-nums" title={value}>
        {value}
      </p>
      <p className="flex flex-wrap items-baseline gap-x-2 text-xs leading-relaxed text-muted">
        {delta} <span>{comparison}</span>
      </p>
    </div>
  );
}

export function Metrics({ data }: { data: UsageResponse }) {
  const lead = data.summaries[0];
  const selected = data.service ? lead : undefined;
  const scope = selected ?? data.totals;
  const comparison = scope.comparison;
  const latency = selected?.comparison.latency;
  const incomplete = comparison.matchedServiceDays < comparison.expectedServiceDays
    || (latency && latency.matchedServiceDays < comparison.expectedServiceDays);
  const leadFailures = lead?.latest.failedRequests ?? null;
  const totalFailures = data.totals.latest.failedRequests;
  const impact = totalFailures && leadFailures !== null ? leadFailures / totalFailures * 100 : null;

  return (
    <section aria-label={selected ? "Selected service metrics" : "All services metrics"} className="grid grid-cols-2 gap-3 sm:grid-cols-3 sm:gap-4">
      <Metric
        label="Failed requests"
        value={count(scope.latest.failedRequests)}
        delta={<Delta value={comparison.change.failedRequests} />}
        comparison={matchedValues(comparison.latest.failedRequests, comparison.previous.failedRequests, count)}
        icon="!"
      />
      <Metric
        label="Weighted error rate"
        value={rate(scope.latest.errorRatePct)}
        delta={<Delta value={comparison.change.errorRatePp} unit=" pp" />}
        comparison={matchedRates(comparison)}
        icon="%"
      />
      {selected && latency ? (
        <Metric
          label="Median daily p95"
          value={milliseconds(selected.latest.medianDailyP95Ms)}
          delta={<Delta value={latency.changeMs} unit=" ms" />}
          comparison={matchedValues(latency.latestMedianDailyP95Ms, latency.previousMedianDailyP95Ms, milliseconds)}
          icon="↗"
          wideOnMobile
        />
      ) : (
        <Metric
          label="Highest-impact service"
          value={lead?.service ?? "—"}
          delta={impact !== null && <span className="font-semibold text-accent">{rate(impact)} of observed failures</span>}
          comparison={lead ? (
            <>
              {count(leadFailures)} observed this week
              <span className="block">
                {matchedValues(lead.comparison.latest.failedRequests, lead.comparison.previous.failedRequests, count)}
              </span>
            </>
          ) : "No service data"}
          icon="#"
          wideOnMobile
        />
      )}
      <div className="col-span-full -mt-1 text-xs leading-relaxed text-muted">
        <p>
          <strong className="font-semibold text-ink">{selected ? "Weekly coverage (days)" : "Weekly coverage (service-days)"}</strong>
          {" · "}Latest {scope.latest.coverage.observedServiceDays}/{comparison.expectedServiceDays}
          {" · "}Prior {scope.previous.coverage.observedServiceDays}/{comparison.expectedServiceDays}
          {" · "}Matched {comparison.matchedServiceDays}/{comparison.expectedServiceDays}
          {latency && ` · p95 matched ${latency.matchedServiceDays}/${comparison.expectedServiceDays}`}
        </p>
        {incomplete && <p>Cards show observed latest-week values. Comparisons use the same service and weekday in both weeks. Latency also needs a p95 value in both.</p>}
      </div>
    </section>
  );
}

function worsening(summary: Summary) {
  const { change: { errorRatePp }, latency: { changeMs } } = summary.comparison;
  return (errorRatePp !== null && errorRatePp > 0) || (changeMs !== null && changeMs > 0);
}

export function OperationalInsight({ summaries, selected, onSelect }: {
  summaries: Summary[];
  selected: string | null;
  onSelect: (service: string) => void;
}) {
  const candidates = summaries.filter(worsening);
  const priority = candidates[0];
  const latencyWatch = candidates.slice(1).reduce<Summary | undefined>((largest, summary) => {
    const increase = summary.comparison.latency.changeMs;
    return increase !== null && increase > (largest?.comparison.latency.changeMs ?? 0) ? summary : largest;
  }, undefined);

  if (!priority) {
    const comparable = summaries.some((summary) =>
      summary.comparison.change.errorRatePp !== null || summary.comparison.latency.changeMs !== null,
    );
    return (
      <aside aria-label="Operational insight" className="surface px-4 py-3 text-sm text-muted">
        <strong className="mr-2 text-ink">Operational insight</strong>
        {comparable ? "Matched comparisons show no increase in error rate or latency." : "There are insufficient matched observations to compare error rate or latency."}
      </aside>
    );
  }

  const signals: string[] = [];
  const { change: { errorRatePp }, latency: { changeMs } } = priority.comparison;
  if (errorRatePp !== null && errorRatePp > 0) {
    const magnitude = isTinyChange(errorRatePp) ? "less than 0.01" : count(errorRatePp);
    signals.push(`error rate rose by ${magnitude} pp`);
  }
  if (changeMs !== null && changeMs > 0) {
    signals.push(`median daily p95 rose by ${milliseconds(changeMs)}`);
  }

  return (
    <aside aria-label="Operational insight" className="flex items-start gap-3 rounded-xl border border-amber-200/80 bg-[#fffbef] px-4 py-3.5 sm:gap-4 sm:px-5">
      <span aria-hidden="true" className="grid size-8 shrink-0 place-content-center rounded-lg bg-amber-100 font-bold text-amber-900">!</span>
      <div className="min-w-0 flex-1">
        <h2 className="text-sm font-bold text-amber-950">
          Review {selected ? priority.service : (
            <><button type="button" onClick={() => onSelect(priority.service)} className="underline decoration-amber-600/50 underline-offset-3 hover:decoration-current">{priority.service}</button> first</>
          )}
        </h2>
        <p className="mt-1 text-sm leading-relaxed text-amber-950">
          {count(priority.latest.failedRequests)} failures observed in the latest week. Across matched days, {signals.join(" and ")}.
          {latencyWatch && (
            <> Also check <button type="button" onClick={() => onSelect(latencyWatch.service)} className="font-semibold underline decoration-amber-600/50 underline-offset-3 hover:decoration-current">{latencyWatch.service}</button> for a {milliseconds(latencyWatch.comparison.latency.changeMs)} rise in median daily p95 across its matched days.</>
          )}
        </p>
      </div>
    </aside>
  );
}

export function ServiceTable({ summaries, selected, onSelect }: {
  summaries: Summary[];
  selected: string | null;
  onSelect: (service: string) => void;
}) {
  const headers = ["Service", "Region", "Failed requests", "Weighted error rate", "Error rate Δ", "Median daily p95", "Latency Δ", "Coverage"];
  return (
    <section aria-labelledby="performance-heading" className="surface min-w-0">
      <div className="flex flex-wrap items-end justify-between gap-2 px-4 py-4 sm:px-5">
        <div>
          <h2 id="performance-heading" className="text-base font-bold tracking-tight">Service performance</h2>
          <p className="mt-0.5 text-xs text-muted">{selected ? "Selected service" : "Ranked by observed failures"} · Latest metrics are observed. Changes use matched days.</p>
        </div>
        <p className="text-xs font-medium text-muted">{summaries.length} {summaries.length === 1 ? "service" : "services"}</p>
      </div>
      <details className="px-4 pb-3 text-xs text-muted sm:px-5">
        <summary className="font-semibold text-accent">Metric definitions</summary>
        <p className="mt-2">Daily p95 is the latency at or below which 95% of requests completed that day. Median daily p95 is the median of those daily values.</p>
        <p className="mt-1">Percentage points (pp) measure the difference between two percentages.</p>
      </details>
      <p className="px-4 pb-2 text-xs text-muted sm:px-5 lg:hidden">Scroll the table to see all metrics.</p>
      <div role="region" aria-label="Service performance metrics" tabIndex={0} className="overflow-x-auto focus-visible:outline-offset-[-2px]">
        <table className="w-full min-w-[920px] border-collapse text-left text-sm tabular-nums">
          <thead className="border-y border-line bg-slate-50 text-xs text-muted">
            <tr>
              {headers.map((header, index) => (
                <th key={header} scope="col" className={`px-3 py-2.5 font-semibold first:sticky first:left-0 first:z-10 first:bg-slate-50 first:pl-5 last:pr-5 ${index > 1 && index < headers.length - 1 ? "text-right" : ""}`}>
                  {header}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {summaries.map((summary, index) => {
              const current = summary.latest.coverage;
              const prior = summary.previous.coverage;
              const comparison = summary.comparison;
              const { latency, expectedServiceDays: expected, matchedServiceDays: matched } = comparison;
              const incomplete = matched < expected;
              const incompleteLatency = latency.matchedServiceDays < expected;
              return (
                <tr key={summary.service} className="group border-b border-line/70 last:border-0 hover:bg-slate-50">
                  <th scope="row" className="sticky left-0 z-10 bg-white px-3 py-3 pl-5 text-left font-semibold whitespace-nowrap group-hover:bg-slate-50">
                    {!selected && <span className="mr-2 inline-block w-4 text-xs font-medium text-muted">{index + 1}</span>}
                    {selected === summary.service ? <span>{summary.service}</span> : (
                      <button type="button" onClick={() => onSelect(summary.service)} className="rounded-sm text-accent underline underline-offset-3 decoration-transparent hover:decoration-current">
                        {summary.service}
                      </button>
                    )}
                  </th>
                  <td className="px-3 py-3 text-xs whitespace-nowrap text-muted">{summary.region ?? "—"}</td>
                  <td className="px-3 py-3 text-right font-semibold">{count(summary.latest.failedRequests)}</td>
                  <td className="px-3 py-3 text-right">{rate(summary.latest.errorRatePct)}</td>
                  <td className="px-3 py-3 text-right">
                    <Delta value={comparison.change.errorRatePp} unit=" pp" />
                    {incomplete && comparison.change.errorRatePp !== null && (
                      <span className="block text-xs whitespace-nowrap text-muted">{matchedRates(comparison)}</span>
                    )}
                  </td>
                  <td className="px-3 py-3 text-right whitespace-nowrap">{milliseconds(summary.latest.medianDailyP95Ms)}</td>
                  <td className="px-3 py-3 text-right">
                    <Delta value={latency.changeMs} unit=" ms" />
                    {incompleteLatency && latency.changeMs !== null && (
                      <span className="block text-xs whitespace-nowrap text-muted">{matchedValues(latency.latestMedianDailyP95Ms, latency.previousMedianDailyP95Ms, milliseconds)}</span>
                    )}
                  </td>
                  <td className={`px-3 py-3 pr-5 text-xs whitespace-nowrap ${incomplete || incompleteLatency ? "font-semibold text-amber-900" : "text-muted"}`}>
                    Latest {current.observedServiceDays}/{expected} · Prior {prior.observedServiceDays}/{expected}
                    <span className="block">Matched {matched}/{expected}{incompleteLatency && ` · p95 ${latency.matchedServiceDays}/${expected}`}</span>
                    {(current.latencyServiceDays !== current.observedServiceDays || prior.latencyServiceDays !== prior.observedServiceDays) && (
                      <span className="block">p95 reported {current.latencyServiceDays}/{expected} · {prior.latencyServiceDays}/{expected}</span>
                    )}
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
    </section>
  );
}
