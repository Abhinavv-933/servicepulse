export type UsageRow = {
  readonly date: string;
  readonly service: string;
  readonly region: string;
  readonly requests: number;
  readonly errors: number;
  readonly p95_ms: number | null;
  readonly cost_usd: number;
};

type CleanedRow = Omit<UsageRow, "cost_usd"> & { readonly cost_usd: number | null };
type QualityIssue = Pick<UsageRow, "date" | "service" | "region"> & {
  kind: "duplicate" | "conflicting-record" | "missing-latency" | "negative-cost";
  count: number;
};
type Period = { from: string; to: string; days: number };

const WEEK_DAYS = 7;
const normalize = (name: string) => name.trim().toLowerCase();

export function cleanUsage(rows: readonly UsageRow[]) {
  const groups = new Map<string, UsageRow[]>();
  for (const row of rows) {
    const key = JSON.stringify([row.date, normalize(row.service), normalize(row.region)]);
    const group = groups.get(key) ?? [];
    group.push(row);
    groups.set(key, group);
  }

  const records: CleanedRow[] = [];
  const issues: QualityIssue[] = [];
  for (const group of groups.values()) {
    const { date, service, region } = group[0];
    const identity = { date, service: normalize(service), region: normalize(region) };
    const distinct = new Map<string, UsageRow>();
    for (const row of group) {
      const signature = JSON.stringify([
        row.service, row.region, row.requests, row.errors, row.p95_ms, row.cost_usd,
      ]);
      distinct.set(signature, row);
    }

    if (distinct.size < group.length) {
      issues.push({ ...identity, kind: "duplicate", count: group.length - distinct.size });
    }

    const candidates = [...distinct.values()];
    const canonical = candidates.filter(
      (row) => row.service === identity.service && row.region === identity.region,
    );
    const eligible = candidates.length === 1 ? candidates : canonical;
    const chosen = eligible.length === 1 ? eligible[0] : undefined;
    if (candidates.length > 1) {
      issues.push({
        ...identity,
        kind: "conflicting-record",
        count: candidates.length - Number(chosen !== undefined),
      });
    }
    if (!chosen) continue;

    if (chosen.p95_ms === null) {
      issues.push({ ...identity, kind: "missing-latency", count: 1 });
    }
    if (chosen.cost_usd < 0) {
      issues.push({ ...identity, kind: "negative-cost", count: 1 });
    }
    records.push({ ...chosen, ...identity, cost_usd: chosen.cost_usd < 0 ? null : chosen.cost_usd });
  }
  return { records, issues };
}

function shiftDate(date: string, days: number) {
  const day = new Date(date + "T00:00:00Z");
  day.setUTCDate(day.getUTCDate() + days);
  return day.toISOString().slice(0, 10);
}

function coverage(records: readonly CleanedRow[], expectedServiceDays: number) {
  return {
    expectedServiceDays,
    observedServiceDays: records.length,
    latencyServiceDays: records.filter((row) => row.p95_ms !== null).length,
  };
}

function within(records: readonly CleanedRow[], { from, to }: Period) {
  return records.filter((row) => row.date >= from && row.date <= to);
}

function traffic(records: readonly CleanedRow[]) {
  let requests = 0;
  let errors = 0;
  for (const row of records) {
    requests += row.requests;
    errors += row.errors;
  }
  return {
    requests: records.length ? requests : null,
    failedRequests: records.length ? errors : null,
    errorRatePct: requests > 0 ? (errors / requests) * 100 : null,
  };
}

function medianDailyP95(records: readonly CleanedRow[]) {
  const values = records.flatMap(({ p95_ms }) => p95_ms === null ? [] : [p95_ms]);
  values.sort((a, b) => a - b);
  if (values.length === 0) return null;
  const midpoint = Math.floor(values.length / 2);
  return values.length % 2 ? values[midpoint] : (values[midpoint - 1] + values[midpoint]) / 2;
}

function change(latest: number | null, previous: number | null) {
  return latest === null || previous === null ? null : latest - previous;
}

function trafficChange(latest: ReturnType<typeof traffic>, previous: ReturnType<typeof traffic>) {
  return {
    failedRequests: change(latest.failedRequests, previous.failedRequests),
    errorRatePp: change(latest.errorRatePct, previous.errorRatePct),
  };
}

function matchWeeks(latest: readonly CleanedRow[], previous: readonly CleanedRow[]) {
  const key = (service: string, date: string) => JSON.stringify([service, date]);
  const priorByDay = new Map(previous.map((row) => [key(row.service, row.date), row]));
  const pairs: { latest: CleanedRow; previous: CleanedRow }[] = [];
  for (const row of latest) {
    const prior = priorByDay.get(key(row.service, shiftDate(row.date, -WEEK_DAYS)));
    if (prior) pairs.push({ latest: row, previous: prior });
  }
  return pairs;
}

export function aggregateUsage(rows: readonly UsageRow[]) {
  // The snapshot contains one region per service and one observation per service-day.
  // Use the source date bounds so rejected rows cannot hide missing edge days.
  const dates = rows.map((row) => row.date).sort();
  if (!dates.length) throw new RangeError("Usage data must contain at least one row.");
  const from = dates[0];
  const to = dates[dates.length - 1];
  const history = { from, to, days: (Date.parse(to) - Date.parse(from)) / 86_400_000 + 1 };
  const latest = { from: shiftDate(to, 1 - WEEK_DAYS), to, days: WEEK_DAYS };
  const previous = {
    from: shiftDate(latest.from, -WEEK_DAYS),
    to: shiftDate(to, -WEEK_DAYS),
    days: WEEK_DAYS,
  };
  const windows = { history, latest, previous };
  const { records, issues } = cleanUsage(rows);
  const services = [...new Set(rows.map((row) => normalize(row.service)))].sort();

  function compare(scope: readonly CleanedRow[], serviceCount: number) {
    const latestRecords = within(scope, latest);
    const previousRecords = within(scope, previous);
    const expectedServiceDays = WEEK_DAYS * serviceCount;
    const latestTraffic = { ...traffic(latestRecords), coverage: coverage(latestRecords, expectedServiceDays) };
    const previousTraffic = { ...traffic(previousRecords), coverage: coverage(previousRecords, expectedServiceDays) };
    const pairs = matchWeeks(latestRecords, previousRecords);
    const matchedLatest = traffic(pairs.map((pair) => pair.latest));
    const matchedPrevious = traffic(pairs.map((pair) => pair.previous));
    return {
      latestRecords,
      previousRecords,
      latestTraffic,
      previousTraffic,
      pairs,
      change: trafficChange(latestTraffic, previousTraffic),
      comparison: {
        expectedServiceDays,
        matchedServiceDays: pairs.length,
        latest: matchedLatest,
        previous: matchedPrevious,
        change: trafficChange(matchedLatest, matchedPrevious),
      },
    };
  }

  const fleet = compare(records, services.length);
  const totals = {
    latest: fleet.latestTraffic,
    previous: fleet.previousTraffic,
    // Keep the existing observed-period deltas available alongside matched comparisons.
    change: fleet.change,
    comparison: fleet.comparison,
    coverage: coverage(records, history.days * services.length),
  };

  const summaries = services.map((service) => {
    const scope = records.filter((row) => row.service === service);
    const metrics = compare(scope, 1);
    const latestP95 = medianDailyP95(metrics.latestRecords);
    const previousP95 = medianDailyP95(metrics.previousRecords);
    const latencyPairs = metrics.pairs.filter(({ latest, previous }) =>
      latest.p95_ms !== null && previous.p95_ms !== null,
    );
    const matchedLatestP95 = medianDailyP95(latencyPairs.map((pair) => pair.latest));
    const matchedPreviousP95 = medianDailyP95(latencyPairs.map((pair) => pair.previous));
    return {
      service,
      region: scope[0]?.region ?? null,
      latest: { ...metrics.latestTraffic, medianDailyP95Ms: latestP95 },
      previous: { ...metrics.previousTraffic, medianDailyP95Ms: previousP95 },
      change: { ...metrics.change, medianDailyP95Ms: change(latestP95, previousP95) },
      comparison: {
        ...metrics.comparison,
        latency: {
          matchedServiceDays: latencyPairs.length,
          latestMedianDailyP95Ms: matchedLatestP95,
          previousMedianDailyP95Ms: matchedPreviousP95,
          changeMs: change(matchedLatestP95, matchedPreviousP95),
        },
      },
      coverage: coverage(scope, history.days),
    };
  });
  summaries.sort((a, b) => (b.latest.failedRequests ?? -1) - (a.latest.failedRequests ?? -1));

  return { windows, services, totals, summaries, records, issues };
}

export function dailyUsage(records: readonly CleanedRow[], service: string, history: Period) {
  const byDate = new Map(
    records.filter((row) => row.service === service).map((row) => [row.date, row]),
  );
  return Array.from({ length: history.days }, (_, offset) => {
    const date = shiftDate(history.from, offset);
    const row = byDate.get(date);
    return {
      date,
      requests: row?.requests ?? null,
      failedRequests: row?.errors ?? null,
      errorRatePct: row && row.requests > 0 ? (row.errors / row.requests) * 100 : null,
      p95Ms: row?.p95_ms ?? null,
      costUsd: row?.cost_usd ?? null,
    };
  });
}

type UsageAggregate = ReturnType<typeof aggregateUsage>;

export type UsageResponse = Pick<UsageAggregate, "windows" | "services" | "totals" | "summaries"> & {
  service: string | null;
  daily: ReturnType<typeof dailyUsage> | null;
  qualityIssues: UsageAggregate["issues"];
};
