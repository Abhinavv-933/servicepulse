import {
  CartesianGrid, Line, LineChart, ReferenceArea, ResponsiveContainer, Tooltip, XAxis, YAxis,
} from "recharts";
import type { UsageResponse } from "../../lib/usage";
import { count, dateRange, milliseconds, rate, shortDate } from "./format";

type Daily = NonNullable<UsageResponse["daily"]>;
type Windows = UsageResponse["windows"];

const charts = [
  { key: "errorRatePct", title: "Daily error rate", color: "#2455c5", format: rate, unit: "%" },
  { key: "p95Ms", title: "Daily p95 latency", color: "#0f766e", format: milliseconds, unit: "ms" },
] as const;

function TrendChart({ data, latest, chart }: {
  data: Daily;
  latest: Windows["latest"];
  chart: (typeof charts)[number];
}) {
  const observed = data.filter((day) => day[chart.key] !== null).length;
  const ticks = data.filter((_, index) => index === 0 || index === data.length - 1 || index % 8 === 0).map((day) => day.date);
  return (
    <figure className="surface min-w-0 px-4 py-4 sm:px-5">
      <figcaption className="mb-3 flex flex-wrap items-baseline justify-between gap-1">
        <h3 className="text-sm font-bold">{chart.title}</h3>
        <span className="text-xs text-muted">{observed}/{data.length} days reported</span>
      </figcaption>
      {observed === 0 ? (
        <p className="grid h-52 place-items-center text-center text-sm text-muted">No observations for this metric.</p>
      ) : (
        <div className="h-52 w-full min-w-0">
          <ResponsiveContainer width="100%" height="100%" minWidth={0}>
            <LineChart data={data} accessibilityLayer title={chart.title} margin={{ top: 10, right: 18, left: 0, bottom: 0 }}>
              <CartesianGrid vertical={false} stroke="#e4ebf3" strokeDasharray="3 3" />
              <XAxis
                dataKey="date" axisLine={false} tickLine={false} tickMargin={10} ticks={ticks}
                tickFormatter={shortDate} tick={{ fontSize: 10, fill: "#54657b" }}
              />
              <YAxis
                width={56} axisLine={false} tickLine={false} tickMargin={5} tickCount={5}
                domain={[0, "auto"]} tick={{ fontSize: 10, fill: "#54657b" }}
                tickFormatter={(value: number) => chart.unit === "%" ? `${count(value)}%` : `${count(value)}\u00a0ms`}
              />
              <ReferenceArea x1={latest.from} x2={latest.to} fill="#dce9fb" fillOpacity={0.55} stroke="none" />
              <Tooltip
                filterNull={false}
                labelFormatter={(value) => shortDate(String(value))}
                formatter={(value) => [typeof value === "number" ? chart.format(value) : "Missing", chart.title]}
                contentStyle={{ borderColor: "#dce4ee", borderRadius: 8, fontSize: 12 }}
              />
              <Line
                dataKey={chart.key} stroke={chart.color} strokeWidth={2.25} connectNulls={false}
                dot={{ r: 2, fill: chart.color, strokeWidth: 0 }} activeDot={{ r: 4 }}
                isAnimationActive={false}
              />
            </LineChart>
          </ResponsiveContainer>
        </div>
      )}
    </figure>
  );
}

export function DailyTrends({ service, overview, daily, windows, children }: {
  service: string;
  overview: boolean;
  daily?: Daily | null;
  windows: Windows;
  children?: React.ReactNode;
}) {
  return (
    <section aria-labelledby="trends-heading" className="min-w-0">
      <div className="mb-3 flex flex-wrap items-end justify-between gap-x-4 gap-y-2">
        <div>
          <h2 id="trends-heading" className="text-lg font-bold tracking-tight">Daily trends</h2>
          <p className="mt-1 text-sm text-muted">
            <strong className="font-semibold text-ink">{service}</strong>
            {overview && " · Highest-impact service"} · {dateRange(windows.history)}
          </p>
        </div>
        {!!daily?.length && (
          <p className="flex items-center gap-2 text-xs text-muted">
            <span aria-hidden="true" className="size-3 rounded-xs border border-[#c5d8f1] bg-[#e7f0fc]" />
            Latest reporting week
          </p>
        )}
      </div>
      {daily?.length ? (
        <>
          <div className="grid min-w-0 gap-4 md:grid-cols-2">
            {charts.map((chart) => <TrendChart key={chart.key} data={daily} latest={windows.latest} chart={chart} />)}
          </div>
          <details className="mt-3 rounded-lg border border-line bg-white px-4 text-sm">
            <summary className="py-2.5 font-semibold text-accent">View daily values</summary>
            <div className="overflow-x-auto">
              <table className="mb-2 w-full border-collapse text-left tabular-nums">
                <thead>
                  <tr className="text-muted">
                    <th scope="col" className="py-2">Date</th>
                    <th scope="col" className="py-2 text-right">Daily error rate</th>
                    <th scope="col" className="py-2 text-right">Daily p95</th>
                  </tr>
                </thead>
                <tbody>
                  {daily.map((day) => (
                    <tr key={day.date} className="border-t border-line">
                      <th scope="row" className="py-2 font-medium"><time dateTime={day.date}>{shortDate(day.date)}</time></th>
                      <td className="py-2 text-right">{day.errorRatePct === null ? "Missing" : rate(day.errorRatePct)}</td>
                      <td className="py-2 text-right">{day.p95Ms === null ? "Missing" : milliseconds(day.p95Ms)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </details>
        </>
      ) : children ?? <p className="surface px-4 py-5 text-sm text-muted">No daily observations are available.</p>}
    </section>
  );
}
