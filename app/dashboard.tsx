"use client";

import { useEffect, useRef, useState } from "react";
import type { UsageResponse } from "../lib/usage";
import { DailyTrends } from "./components/daily-trends";
import { DataQuality } from "./components/data-quality";
import { dateRange } from "./components/format";
import { Metrics, OperationalInsight, ServiceTable } from "./components/overview";

type Result = {
  key: string;
  data?: UsageResponse;
  error?: true;
};

function useUsage(service: string | null, selectionVersion = 0) {
  const [attempt, setAttempt] = useState(0);
  const [result, setResult] = useState<Result>();
  const path = service ? `/api/usage?${new URLSearchParams({ service })}` : "/api/usage";
  const key = `${path}:${selectionVersion}:${attempt}`;

  useEffect(() => {
    if (service === null) return;
    const controller = new AbortController();

    async function load() {
      try {
        const response = await fetch(path, { signal: controller.signal });
        if (!response.ok) throw new Error(`Usage request failed (${response.status})`);
        const data: UsageResponse = await response.json();
        if (data.service !== (service || null)) throw new Error("Incorrect usage scope");
        if (!controller.signal.aborted) setResult({ key, data });
      } catch {
        if (!controller.signal.aborted) setResult({ key, error: true });
      }
    }

    void load();
    return () => controller.abort();
  }, [key, path, service]);

  // The key also covers the render before React cleans up a superseded effect.
  const current = result?.key === key && service !== null ? result : undefined;
  return { ...current, retry: () => setAttempt((value) => value + 1) };
}

function Loading({ label, metrics = false }: { label: string; metrics?: boolean }) {
  return (
    <div role="status" className="space-y-3">
      <p className="text-sm font-medium text-muted">{label}</p>
      {metrics && (
        <div aria-hidden="true" className="grid gap-3 sm:grid-cols-3">
          {[0, 1, 2].map((item) => (
            <div key={item} className="surface flex h-28 flex-col justify-center gap-3 p-5">
              <span className="h-2.5 w-24 rounded-sm bg-slate-100" />
              <span className="h-6 w-32 rounded-md bg-slate-100" />
            </div>
          ))}
        </div>
      )}
    </div>
  );
}

function LoadError({ message, retry }: { message: string; retry: () => void }) {
  return (
    <div role="alert" className="surface flex flex-wrap items-center justify-between gap-3 px-4 py-4">
      <p className="text-sm font-semibold text-worsening">{message}</p>
      <button type="button" onClick={retry} className="rounded-md border border-line px-3 py-1.5 text-sm font-semibold text-accent hover:bg-accent-soft">
        Try again
      </button>
    </div>
  );
}

export function Dashboard() {
  const [selection, setSelection] = useState({ service: "", version: 0 });
  const selectRef = useRef<HTMLSelectElement>(null);
  const overview = useUsage("");
  const highestImpact = overview.data?.summaries[0];
  const trendService = selection.service || highestImpact?.service || null;
  const detail = useUsage(trendService, selection.version);
  const active = selection.service ? detail : overview;
  const windows = overview.data?.windows;
  const data = active.data;

  function selectService(service: string) {
    setSelection((previous) =>
      service === previous.service ? previous : { service, version: previous.version + 1 },
    );
  }

  function openService(service: string) {
    selectRef.current?.focus();
    selectService(service);
  }

  return (
    <>
      <header className="border-b border-line bg-white">
        <div className="mx-auto flex h-15 max-w-[90rem] items-center gap-2.5 px-4 sm:px-6 lg:px-10">
          <span aria-hidden="true" className="flex size-8 items-center justify-center gap-[3px] rounded-lg bg-accent">
            <i className="h-2 w-[3px] rounded-full bg-white/80" />
            <i className="h-4 w-[3px] rounded-full bg-white" />
            <i className="h-3 w-[3px] rounded-full bg-white/90" />
          </span>
          <span className="text-lg font-bold tracking-tight">ServicePulse</span>
        </div>
      </header>
      <main className="mx-auto flex max-w-[90rem] flex-col gap-5 px-4 pt-6 pb-10 sm:px-6 sm:pt-8 lg:px-10">
        <div className="flex flex-col justify-between gap-4 sm:flex-row sm:items-end">
          <div>
            <h1 className="text-[clamp(1.65rem,4vw,2.1rem)] leading-tight font-bold tracking-tight">Service overview</h1>
            {windows && (
              <dl className="mt-2 flex flex-wrap gap-x-5 gap-y-1 text-sm text-muted">
                <div className="flex flex-wrap gap-x-1.5">
                  <dt className="font-semibold text-ink">Reporting period</dt>
                  <dd>{dateRange(windows.latest)}</dd>
                </div>
                <div className="flex flex-wrap gap-x-1.5">
                  <dt className="font-semibold text-ink">Comparison period</dt>
                  <dd>{dateRange(windows.previous)}</dd>
                </div>
              </dl>
            )}
          </div>
          <div className="w-full shrink-0 sm:w-56">
            <label htmlFor="service-filter" className="mb-1.5 block text-xs font-semibold text-muted">Service</label>
            <select
              id="service-filter" ref={selectRef} value={selection.service}
              disabled={!overview.data?.services.length}
              onChange={(event) => selectService(event.target.value)}
              className="surface h-10 w-full px-3 text-sm font-semibold disabled:cursor-default disabled:text-muted"
            >
              <option value="">All services</option>
              {overview.data?.services.map((service) => <option key={service} value={service}>{service}</option>)}
            </select>
          </div>
        </div>

        {active.error ? (
          <LoadError message={selection.service ? `Could not load ${selection.service}.` : "Could not load service usage."} retry={active.retry} />
        ) : !data ? (
          <Loading label={selection.service ? `Loading ${selection.service}…` : "Loading service usage…"} metrics />
        ) : !data.summaries.length ? (
          <p role="status" className="surface px-4 py-5 text-sm text-muted">No service usage is available for this view.</p>
        ) : (
          <>
            <Metrics data={data} />
            <OperationalInsight summaries={data.summaries} selected={data.service} onSelect={openService} />
            <ServiceTable summaries={data.summaries} selected={data.service} onSelect={openService} />
            {trendService && (
              <DailyTrends
                key={trendService} service={trendService} overview={!selection.service}
                daily={detail.data?.daily} windows={data.windows}
              >
                {detail.error ? (
                  <LoadError message="Could not load daily trends." retry={detail.retry} />
                ) : detail.data ? undefined : <Loading label="Loading daily trends…" />}
              </DailyTrends>
            )}
          </>
        )}

        {overview.data && <DataQuality overview={overview.data} />}
      </main>
    </>
  );
}
