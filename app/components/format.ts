const dateFormat = new Intl.DateTimeFormat("en-US", {
  month: "short",
  day: "numeric",
  timeZone: "UTC",
});
const numberFormat = new Intl.NumberFormat("en-US", { maximumFractionDigits: 2 });

export const shortDate = (date: string) => dateFormat.format(new Date(date + "T00:00:00Z"));
export function dateRange({ from, to }: { from: string; to: string }) {
  const fromYear = from.slice(0, 4);
  const toYear = to.slice(0, 4);
  return fromYear === toYear
    ? `${shortDate(from)} – ${shortDate(to)}, ${toYear}`
    : `${shortDate(from)}, ${fromYear} – ${shortDate(to)}, ${toYear}`;
}

export const count = (value: number | null) => value === null ? "—" : numberFormat.format(value);
export const rate = (value: number | null, decimals = 2) => value === null ? "—" : `${value.toFixed(decimals)}%`;
export const milliseconds = (value: number | null) => value === null ? "—" : `${count(value)} ms`;

export const isTinyChange = (value: number) => value !== 0 && Math.abs(value) < 0.01;

export function changeText(value: number, unit: "" | " pp" | " ms") {
  if (value === 0) return `0${unit}`;
  if (isTinyChange(value)) return `${value > 0 ? "↑" : "↓"} <0.01${unit}`;
  return `${value > 0 ? "+" : "−"}${count(Math.abs(value))}${unit}`;
}
