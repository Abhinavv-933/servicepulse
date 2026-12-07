import assert from "node:assert/strict";
import test from "node:test";
import { GET } from "../app/api/usage/route.ts";
import source from "../service-usage.json" with { type: "json" };
import { aggregateUsage, cleanUsage, dailyUsage, type UsageRow } from "../lib/usage.ts";

const row = (date: string, values: Partial<UsageRow> = {}): UsageRow => ({
  date,
  service: "example",
  region: "test-1",
  requests: 100,
  errors: 10,
  p95_ms: 100,
  cost_usd: 10,
  ...values,
});

test("cleaning keeps one canonical row and preserves traffic when cost or latency is unavailable", () => {
  const canonical = row("2026-01-01");
  const partial = row("2026-01-02", { p95_ms: null, cost_usd: -10 });
  const inputs = Object.freeze([
    Object.freeze({ ...canonical, service: "Example", requests: 500 }),
    Object.freeze(canonical),
    Object.freeze({ ...canonical }),
    Object.freeze(partial),
  ]);

  const { records, issues } = cleanUsage(inputs);
  assert.deepEqual(records, [canonical, { ...partial, cost_usd: null }]);
  assert.deepEqual(issues.map(({ kind, count }) => [kind, count]), [
    ["duplicate", 1],
    ["conflicting-record", 1],
    ["missing-latency", 1],
    ["negative-cost", 1],
  ]);
});

test("aggregation uses calendar weeks, weighted rates, observed latency, and explicit gaps", () => {
  const result = aggregateUsage([
    row("2026-01-01", { p95_ms: 60 }),
    row("2026-01-07", { p95_ms: 100 }),
    row("2026-01-08", { requests: 100, errors: 50, p95_ms: 300 }),
    row("2026-01-13", { requests: 400, errors: 0, p95_ms: null }),
    row("2026-01-14", { requests: 500, errors: 0, p95_ms: 100 }),
  ]);
  const [summary] = result.summaries;

  assert.deepEqual(result.windows.latest, { from: "2026-01-08", to: "2026-01-14", days: 7 });
  assert.deepEqual(result.windows.previous, { from: "2026-01-01", to: "2026-01-07", days: 7 });
  assert.equal(summary.latest.failedRequests, 50);
  assert.equal(summary.latest.errorRatePct, 5);
  assert.equal(summary.latest.medianDailyP95Ms, 200);
  assert.deepEqual(summary.change, { failedRequests: 30, errorRatePp: -5, medianDailyP95Ms: 120 });
  assert.deepEqual(summary.latest.coverage, {
    expectedServiceDays: 7, observedServiceDays: 3, latencyServiceDays: 2,
  });

  const daily = dailyUsage(result.records, "example", result.windows.history);
  assert.equal(daily.length, 14);
  assert.equal(daily[1].date, "2026-01-02");
  assert.equal(daily[1].failedRequests, null);
  assert.equal(daily[12].failedRequests, 0);
  assert.equal(daily[12].p95Ms, null);
});

test("the original snapshot reproduces the audit and retains the gateway gap", () => {
  const result = aggregateUsage(source);
  assert.equal(result.services.length, 8);
  assert.deepEqual(result.totals.coverage, {
    expectedServiceDays: 240, observedServiceDays: 239, latencyServiceDays: 237,
  });
  assert.equal(result.totals.latest.failedRequests, 62_655);
  assert.equal(result.totals.previous.failedRequests, 34_393);
  assert.equal(result.totals.latest.errorRatePct?.toFixed(4), "0.5993");
  const [first] = result.summaries;
  assert.equal(first.service, "search");
  assert.equal(first.latest.failedRequests, 42_156);
  assert.equal(first.latest.errorRatePct?.toFixed(4), "2.6951");
  assert.equal(first.previous.errorRatePct?.toFixed(4), "0.8405");
  assert.equal(first.latest.medianDailyP95Ms, 1102);
  assert.equal(first.previous.medianDailyP95Ms, 264);

  const gateway = dailyUsage(result.records, "web-gateway", result.windows.history);
  assert.equal(gateway.find(({ date }) => date === "2026-10-19")?.requests, null);
});

test("complete weeks give the same comparisons on matched and observed values", () => {
  const rows = Array.from({ length: 14 }, (_, index) =>
    row(`2026-01-${String(index + 1).padStart(2, "0")}`, {
      requests: (index + 1) * 100,
      errors: index + 2,
      p95_ms: index * 10,
    }),
  );
  const { summaries: [service], totals } = aggregateUsage(rows);
  for (const summary of [service, totals]) {
    assert.equal(summary.comparison.matchedServiceDays, 7);
    assert.equal(summary.comparison.expectedServiceDays, 7);
    for (const period of ["latest", "previous"] as const) {
      assert.equal(summary.comparison[period].failedRequests, summary[period].failedRequests);
      assert.equal(summary.comparison[period].errorRatePct, summary[period].errorRatePct);
    }
    assert.equal(summary.comparison.change.failedRequests, summary.change.failedRequests);
    assert.equal(summary.comparison.change.errorRatePp, summary.change.errorRatePp);
  }
  assert.deepEqual(service.comparison.latency, {
    matchedServiceDays: 7,
    latestMedianDailyP95Ms: service.latest.medianDailyP95Ms,
    previousMedianDailyP95Ms: service.previous.medianDailyP95Ms,
    changeMs: service.change.medianDailyP95Ms,
  });
});

test("equal observed coverage can hide different gaps, and null latency only removes its own pair", () => {
  const { summaries: [service] } = aggregateUsage([
    row("2026-01-01", { requests: 1_000, errors: 10, p95_ms: 90 }),
    row("2026-01-02", { errors: 30, p95_ms: null }),
    row("2026-01-03", { requests: 1_000, errors: 500, p95_ms: 700 }),
    row("2026-01-05", { requests: 200, errors: 4, p95_ms: 200 }),
    row("2026-01-08", { service: "Example", errors: 20, p95_ms: 120 }),
    row("2026-01-09", { requests: 900, errors: 9, p95_ms: 300 }),
    row("2026-01-12", { errors: 3, p95_ms: null }),
    row("2026-01-14", { requests: 1_000, errors: 100, p95_ms: 400 }),
  ]);

  assert.equal(service.previous.coverage.observedServiceDays, 4);
  assert.equal(service.latest.coverage.observedServiceDays, 4);
  assert.equal(service.previous.failedRequests, 544);
  assert.equal(service.latest.failedRequests, 132);
  assert.equal(service.comparison.matchedServiceDays, 3);
  assert.deepEqual(service.comparison.previous, {
    requests: 1_300, failedRequests: 44, errorRatePct: (44 / 1_300) * 100,
  });
  assert.deepEqual(service.comparison.latest, {
    requests: 1_100, failedRequests: 32, errorRatePct: (32 / 1_100) * 100,
  });
  assert.equal(service.comparison.change.failedRequests, -12);
  assert.equal(service.comparison.change.errorRatePp, (32 / 1_100) * 100 - (44 / 1_300) * 100);
  assert.deepEqual(service.comparison.latency, {
    matchedServiceDays: 1, previousMedianDailyP95Ms: 90, latestMedianDailyP95Ms: 120, changeMs: 30,
  });
});

test("fleet matching keeps other services on days with a gap and preserves the observed ranking", () => {
  const { totals, summaries } = aggregateUsage([
    row("2026-01-01", { service: "a", errors: 1 }),
    row("2026-01-02", { service: "a", errors: 2 }),
    row("2026-01-09", { service: "a", errors: 12 }),
    row("2026-01-14", { service: "a", errors: 100 }),
    row("2026-01-01", { service: "b", errors: 4 }),
    row("2026-01-02", { service: "b", errors: 6 }),
    row("2026-01-07", { service: "b", errors: 7 }),
    row("2026-01-08", { service: "b", errors: 14 }),
    row("2026-01-09", { service: "b", errors: 16 }),
    row("2026-01-14", { service: "b", errors: 17 }),
  ]);

  assert.equal(totals.comparison.expectedServiceDays, 14);
  assert.equal(totals.comparison.matchedServiceDays, 4);
  assert.equal(totals.comparison.previous.failedRequests, 19);
  assert.equal(totals.comparison.latest.failedRequests, 59);
  assert.equal(totals.comparison.change.failedRequests, 40);
  assert.equal(totals.comparison.latest.errorRatePct, (59 / 400) * 100);
  assert.deepEqual(summaries.map((service) => service.service), ["a", "b"]);
});

test("unpaired observations leave both matched baselines and deltas unavailable", () => {
  const { summaries: [service] } = aggregateUsage([row("2026-01-01"), row("2026-01-14")]);
  assert.equal(service.previous.failedRequests, 10);
  assert.equal(service.latest.failedRequests, 10);
  assert.equal(service.comparison.matchedServiceDays, 0);
  for (const period of ["latest", "previous"] as const) {
    assert.deepEqual(service.comparison[period], { requests: null, failedRequests: null, errorRatePct: null });
  }
  assert.deepEqual(service.comparison.change, { failedRequests: null, errorRatePp: null });
  assert.deepEqual(service.comparison.latency, {
    matchedServiceDays: 0, latestMedianDailyP95Ms: null, previousMedianDailyP95Ms: null, changeMs: null,
  });
});

test("the API retains observed metrics and null daily gaps while exposing matched comparisons", async () => {
  const response = GET(new Request("http://localhost/api/usage?service=web-gateway"));
  assert.equal(response.status, 200);
  const data = await response.json();
  assert.equal(data.service, "web-gateway");
  assert.equal(data.summaries.length, 1);
  assert.equal(data.totals.comparison.matchedServiceDays, 55);
  const [gateway] = data.summaries;
  assert.equal(gateway.change.failedRequests, 696);
  assert.equal(gateway.comparison.matchedServiceDays, 6);
  assert.equal(gateway.comparison.latest.failedRequests, 3_629);
  assert.equal(gateway.comparison.previous.failedRequests, 3_411);
  assert.equal(gateway.comparison.change.failedRequests, 218);
  assert.equal(data.daily.length, 30);
  const missing = data.daily.find(({ date }: { date: string }) => date === "2026-10-19");
  assert.equal(missing?.errorRatePct, null);
  assert.equal(missing?.p95Ms, null);
});

test("the API accepts the overview and rejects unknown, empty, and repeated service filters", async () => {
  const base = "http://localhost/api/usage";
  const overview = GET(new Request(base));
  assert.equal(overview.status, 200);
  const { service, daily, services } = await overview.json();
  assert.equal(service, null);
  assert.equal(daily, null);
  assert.equal(services.length, 8);

  for (const query of ["service=unknown", "service=", "service=search&service=search"]) {
    const invalid = GET(new Request(`${base}?${query}`));
    assert.equal(invalid.status, 400);
    assert.deepEqual(await invalid.json(), { error: "Provide one service from the list.", services });
  }
});
