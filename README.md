# ServicePulse

ServicePulse is a service monitoring dashboard for an operations lead with ten minutes to triage the morning’s issues. It uses 30 days of data from eight services to show where failures are concentrated and whether reliability or latency is worsening.

## Getting started

Use **Node.js 22.13 or later** and npm. The locked Next.js version, 16.5.1, requires Node.js 20.9 or later. This project’s higher minimum also supports running the TypeScript tests directly in Node.js.

```sh
npm ci
npm run dev
```

Open [http://localhost:3000](http://localhost:3000). After installation, `npm run dev` is the single startup command.

| Command | Purpose |
| --- | --- |
| `npm test` | Run the automated tests |
| `npm run lint` | Run ESLint |
| `npm run build` | Build the production app |

## Features

- Fleet overview and service filtering, with weekly KPI cards and a table ranked by observed failures.
- Daily error-rate and p95 latency charts with visible gaps for missing observations.
- Automatic triage insights based on failure volume and worsening matched-day metrics.
- Separate weekly, matched-day, and full-dataset coverage, plus data-quality notes.

## Architecture

The Next.js App Router serves a TypeScript dashboard styled with Tailwind CSS. Recharts renders the daily series. The server-side [data module](lib/usage.ts) cleans the bundled JSON and calculates metrics. The dashboard reads from `GET /api/usage` for the overview and `GET /api/usage?service=<name>` for per-service detail. The fixed, read-only snapshot needs no persistence or user accounts, so the assignment uses neither a database nor authentication.

## Data-handling decisions

- Count the exact October 12 `payments-api` duplicate once.
- Keep the canonical October 19 `payments-api` record and exclude the conflicting `Payments-API` record. Its service identity is unverified.
- Preserve the missing October 19 `web-gateway` service-day and the two null latency values as chart gaps. Keep the valid traffic counts on days with missing latency.
- Flag the October 9 negative `search` cost and expose it as null in the API. The original value remains in the source.

[service-usage.json](service-usage.json) is unchanged. The cleaned snapshot covers 239 of 240 expected service-days, with latency available for 237.

## Metric definitions and matched-day comparisons

- **Failed requests** are the sum of recorded errors.
- **Weighted error rate** is `sum(errors) / sum(requests) × 100`. Changes are expressed in percentage points.
- **Median daily p95** is the median of the available daily p95 latency values. A weekly request-level p95 requires the underlying latency distribution.

The latest seven calendar days in the snapshot are compared with the preceding seven. Each pair uses the same canonical service and UTC weekday. Fleet comparisons pair individual service-days. Latency pairs require a p95 value in both weeks. Baselines and changes use the same pairs, and a comparison is unavailable when no usable pairs exist.

For `web-gateway`, observed failures rose from **3,411 to 4,107 (+696)** across six prior days and seven latest days. Across the six matched weekdays, they rose from **3,411 to 3,629 (+218)**. The dashboard retains the observed weekly totals and ranking and labels the matched comparison separately.

## Key operational finding

Investigate `search` first. It accounted for **42,156 of 62,655** observed failures in the latest week, about **67%** of the fleet total. Across seven matched days, its weighted error rate rose from **0.84% to 2.70%** and its median daily p95 rose from **264 ms to 1,102 ms**.

## Testing

`npm test` passed all **9 tests**. They cover cleaning, weighted rates, latency medians, reporting windows, missing observations, service-day matching, unavailable comparisons, and API filter validation.

## Trade-offs and future improvement

Date-range filtering and text search were deferred so the default weekly triage view and eight-service selector could be completed and verified. Collecting mergeable latency histograms would let us combine request distributions and estimate the aggregated weekly p95 at the histogram’s resolution. The identity of the conflicting October 19 record and the reason for the negative cost still require source confirmation.
