import source from "../../../service-usage.json" with { type: "json" };
import { aggregateUsage, dailyUsage, type UsageResponse } from "../../../lib/usage.ts";

const { windows, services, totals, summaries, records, issues } = aggregateUsage(source);

export function GET(request: Request) {
  const filters = new URL(request.url).searchParams.getAll("service");
  const service = filters[0] ?? null;
  if (filters.length > 1 || (service !== null && !services.includes(service))) {
    return Response.json({ error: "Provide one service from the list.", services }, { status: 400 });
  }

  return Response.json({
    service,
    services,
    windows,
    totals,
    summaries: service === null ? summaries : summaries.filter((row) => row.service === service),
    daily: service === null ? null : dailyUsage(records, service, windows.history),
    qualityIssues: service === null ? issues : issues.filter((issue) => issue.service === service),
  } satisfies UsageResponse);
}
