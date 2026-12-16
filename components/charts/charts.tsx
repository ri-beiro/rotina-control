"use client";
import * as React from "react";
import {
  ResponsiveContainer, BarChart, Bar, LineChart, Line, XAxis, YAxis, CartesianGrid, Tooltip, LabelList,
} from "recharts";
import { Table2, BarChart3 } from "lucide-react";
import { Card, CardHeader } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { EmptyState } from "@/components/ui/empty";
import { formatNumber } from "@/lib/domain/labels";

/**
 * Cores categóricas das frentes, em ordem fixa, validadas para daltonismo
 * (scripts de validação do método de visualização). O ciano exige rótulos ou
 * tabela (contraste < 3:1 sobre branco): todo gráfico tem legenda, tooltip e
 * visão em tabela.
 */
export const SERIES_COLORS = { seguranca: "#005EB8", qualidade: "#00ACED", canhotos: "#7B5CD6" } as const;
export const STATUS_COLORS = { info: "#4F86C6", brand: "#005EB8", danger: "#C4314B", success: "#12805C", warning: "#B45309", neutral: "#8593A6" } as const;

export interface Series { key: string; label: string; color: string }

const axis = { fontSize: 11, fill: "#5b6b80" };

function Legend({ series }: { series: Series[] }) {
  if (series.length < 2) return null;
  return (
    <ul className="flex flex-wrap gap-x-4 gap-y-1 text-xs text-ink-muted" aria-label="Legenda">
      {series.map((s) => (
        <li key={s.key} className="flex items-center gap-1.5">
          <span className="size-2.5 rounded-[3px]" style={{ background: s.color }} aria-hidden />
          {s.label}
        </li>
      ))}
    </ul>
  );
}

function ChartTooltip({ active, payload, label, series, xFormat }: {
  active?: boolean; payload?: { dataKey: string; value: number }[]; label?: string; series: Series[]; xFormat?: (v: string) => string;
}) {
  if (!active || !payload?.length) return null;
  return (
    <div className="rounded-lg border border-line bg-white px-3 py-2 text-xs shadow-lg">
      <p className="mb-1 font-medium text-ink">{xFormat ? xFormat(String(label)) : label}</p>
      {payload.map((p) => {
        const s = series.find((x) => x.key === p.dataKey);
        return (
          <p key={p.dataKey} className="flex items-center gap-2 text-ink-muted">
            <span className="size-2 rounded-sm" style={{ background: s?.color }} aria-hidden />
            {s?.label}: <span className="ml-auto pl-3 font-medium text-ink tabular">{formatNumber(p.value)}</span>
          </p>
        );
      })}
    </div>
  );
}

export function ChartCard({ title, description, series, data, xKey, xFormat, children, isEmpty, emptyText, className }: {
  title: string; description?: string; series: Series[]; data: Record<string, unknown>[]; xKey: string;
  xFormat?: (v: string) => string; children: React.ReactNode; isEmpty?: boolean; emptyText?: string; className?: string;
}) {
  const [table, setTable] = React.useState(false);
  return (
    <Card className={className}>
      <CardHeader title={title} description={description}
        action={!isEmpty && (
          <Button variant="ghost" size="icon-sm" onClick={() => setTable((v) => !v)} aria-label={table ? "Ver gráfico" : "Ver tabela"} title={table ? "Ver gráfico" : "Ver tabela"}>
            {table ? <BarChart3 /> : <Table2 />}
          </Button>
        )} />
      <div className="px-5 pb-4 pt-3">
        {isEmpty ? (
          <EmptyState compact title="Sem registros no período" description={emptyText ?? "O gráfico aparece quando houver dados. Ausência de registro não é resultado zero."} />
        ) : table ? (
          <div className="max-h-72 overflow-auto">
            <table className="w-full text-xs">
              <thead className="text-ink-muted"><tr><th className="py-1.5 text-left font-medium">Período</th>{series.map((s) => <th key={s.key} className="py-1.5 text-right font-medium">{s.label}</th>)}</tr></thead>
              <tbody className="divide-y divide-line">
                {data.map((d, i) => (
                  <tr key={i}><td className="py-1.5">{xFormat ? xFormat(String(d[xKey])) : String(d[xKey])}</td>{series.map((s) => <td key={s.key} className="py-1.5 text-right tabular">{formatNumber(Number(d[s.key] ?? 0))}</td>)}</tr>
                ))}
              </tbody>
            </table>
          </div>
        ) : (
          <>
            <div className="mb-2"><Legend series={series} /></div>
            <div className="h-64">{children}</div>
          </>
        )}
      </div>
    </Card>
  );
}

export function BarSeries({ data, xKey, series, xFormat, stacked, horizontal, showValues }: {
  data: Record<string, unknown>[]; xKey: string; series: Series[]; xFormat?: (v: string) => string; stacked?: boolean; horizontal?: boolean; showValues?: boolean;
}) {
  return (
    <ResponsiveContainer width="100%" height="100%">
      <BarChart data={data} layout={horizontal ? "vertical" : "horizontal"} margin={{ top: 8, right: horizontal ? 32 : 8, left: horizontal ? 8 : -16, bottom: 0 }} barCategoryGap="28%" barGap={2}>
        <CartesianGrid stroke="#eef1f5" vertical={horizontal} horizontal={!horizontal} />
        {horizontal ? (
          <>
            <XAxis type="number" tick={axis} axisLine={false} tickLine={false} allowDecimals={false} />
            <YAxis type="category" dataKey={xKey} tick={axis} axisLine={false} tickLine={false} width={120} tickFormatter={xFormat} />
          </>
        ) : (
          <>
            <XAxis dataKey={xKey} tick={axis} axisLine={false} tickLine={false} tickFormatter={xFormat} interval="preserveStartEnd" />
            <YAxis tick={axis} axisLine={false} tickLine={false} allowDecimals={false} />
          </>
        )}
        <Tooltip cursor={{ fill: "rgba(0,94,184,0.05)" }} content={<ChartTooltip series={series} xFormat={xFormat} />} />
        {series.map((s, i) => (
          <Bar key={s.key} dataKey={s.key} name={s.label} fill={s.color} stackId={stacked ? "a" : undefined}
            stroke="#fff" strokeWidth={stacked ? 2 : 0} maxBarSize={horizontal ? 22 : 28}
            radius={stacked ? (i === series.length - 1 ? (horizontal ? [0, 4, 4, 0] : [4, 4, 0, 0]) : 0) : horizontal ? [0, 4, 4, 0] : [4, 4, 0, 0]}>
            {showValues && <LabelList dataKey={s.key} position={horizontal ? "right" : "top"} style={{ fontSize: 11, fill: "#0f1b2d" }} formatter={(v: unknown) => (Number(v) ? formatNumber(Number(v)) : "")} />}
          </Bar>
        ))}
      </BarChart>
    </ResponsiveContainer>
  );
}

export function LineSeries({ data, xKey, series, xFormat }: { data: Record<string, unknown>[]; xKey: string; series: Series[]; xFormat?: (v: string) => string }) {
  return (
    <ResponsiveContainer width="100%" height="100%">
      <LineChart data={data} margin={{ top: 8, right: 12, left: -16, bottom: 0 }}>
        <CartesianGrid stroke="#eef1f5" vertical={false} />
        <XAxis dataKey={xKey} tick={axis} axisLine={false} tickLine={false} tickFormatter={xFormat} interval="preserveStartEnd" />
        <YAxis tick={axis} axisLine={false} tickLine={false} allowDecimals={false} />
        <Tooltip cursor={{ stroke: "#cfd7e3" }} content={<ChartTooltip series={series} xFormat={xFormat} />} />
        {series.map((s) => (
          <Line key={s.key} type="monotone" dataKey={s.key} name={s.label} stroke={s.color} strokeWidth={2}
            dot={{ r: 3, strokeWidth: 2, stroke: "#fff", fill: s.color }} activeDot={{ r: 5, stroke: "#fff", strokeWidth: 2 }} />
        ))}
      </LineChart>
    </ResponsiveContainer>
  );
}

export const shortDate = (iso: string) => `${iso.slice(8, 10)}/${iso.slice(5, 7)}`;
export const shortMonth = (iso: string) => {
  const m = ["jan", "fev", "mar", "abr", "mai", "jun", "jul", "ago", "set", "out", "nov", "dez"][Number(iso.slice(5, 7)) - 1];
  return `${m}/${iso.slice(2, 4)}`;
};
