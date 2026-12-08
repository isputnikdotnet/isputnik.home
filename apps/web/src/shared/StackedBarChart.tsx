import { useState } from "react";
import { Button } from "./Button";
import "../styles/components/stacked-bar-chart.css";

export interface StackedBarRow {
  key: string;
  label: string;
  values: number[];
  /** A separate indicator, never added to the numeric axis (e.g. failures on a byte chart). */
  marker?: string;
}

/** Responsive, keyboard/touch-readable bars with an exact-value table alternative. */
export function StackedBarChart({ label, rows, series, formatValue, markerLabel, tableLabel, dateLabel }: {
  label: string;
  rows: StackedBarRow[];
  series: { label: string; tone: "blue" | "success" }[];
  formatValue: (value: number) => string;
  markerLabel: string;
  tableLabel: string;
  dateLabel: string;
}) {
  const [selected, setSelected] = useState<string | null>(null);
  const max = Math.max(2, ...rows.map((row) => row.values.reduce((sum, n) => sum + n, 0)));
  const describe = (row: StackedBarRow) => [row.label, ...series.map((s, i) => `${s.label}: ${formatValue(row.values[i] ?? 0)}`), row.marker].filter(Boolean).join(" · ");
  const active = rows.find((row) => row.key === selected) ?? rows.at(-1);
  return <figure className="stacked-chart" aria-label={label}>
    <div className="stacked-chart-legend">
      {series.map((s) => <span key={s.label}><i className={`chart-swatch is-${s.tone}`} />{s.label}</span>)}
      <span><i className="chart-swatch is-marker" />{markerLabel}</span>
    </div>
    <div className="stacked-chart-frame">
      <div className="stacked-chart-axis" aria-hidden="true">{[1, 0.5, 0].map((n) => <span key={n}>{formatValue(max * n)}</span>)}</div>
      <div className="stacked-chart-plot">
        <div className="stacked-chart-grid" aria-hidden="true"><i /><i /><i /></div>
        {rows.map((row) => <Button key={row.key} variant="bare" className={`stacked-chart-bar${row.key === active?.key ? " is-selected" : ""}`}
          title={describe(row)} aria-label={describe(row)} aria-pressed={row.key === active?.key} onClick={() => setSelected(row.key)} onFocus={() => setSelected(row.key)}>
          {row.marker && <span className="stacked-chart-marker" aria-hidden="true" />}
          {row.values.map((value, index) => <span key={index} aria-hidden="true" className={`stacked-chart-segment is-${series[index]?.tone ?? "blue"}`}
            style={{ height: `${Math.max(0, value) / max * 100}%` }} />)}
        </Button>)}
      </div>
    </div>
    <div className="stacked-chart-dates" aria-hidden="true">{rows.filter((_, i) => i === 0 || i === rows.length - 1 || i === Math.floor(rows.length / 2)).map((row) => <span key={row.key}>{row.label}</span>)}</div>
    <figcaption className="stacked-chart-value" aria-live="polite">{active ? describe(active) : ""}</figcaption>
    <details className="stacked-chart-details"><summary>{tableLabel}</summary><div className="stacked-chart-table">
      <table className="datagrid"><thead><tr><th>{dateLabel}</th>{series.map((s) => <th key={s.label}>{s.label}</th>)}<th>{markerLabel}</th></tr></thead>
        <tbody>{rows.map((row) => <tr key={row.key}><td>{row.label}</td>{row.values.map((value, i) => <td key={i}>{formatValue(value)}</td>)}<td>{row.marker ?? "—"}</td></tr>)}</tbody>
      </table>
    </div></details>
  </figure>;
}
