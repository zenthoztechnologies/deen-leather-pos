import React, { useLayoutEffect, useRef, useState } from 'react';
import { axisNum, lkr } from '../../lib/format';

// Single-series chart colour (validated: >= 3:1 on the glass surface).
const SERIES = '#b4450e';
const GRID = '#efe4d8';
const MUTED = '#8c8279';

const useWidth = () => {
  const ref = useRef<HTMLDivElement>(null);
  const [width, setWidth] = useState(0);
  useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return;
    setWidth(el.clientWidth);
    const ro = new ResizeObserver(([entry]) => setWidth(Math.round(entry.contentRect.width)));
    ro.observe(el);
    return () => ro.disconnect();
  }, []);
  return [ref, width] as const;
};

const niceMax = (max: number) => {
  if (max <= 0) return 1;
  const pow = 10 ** Math.floor(Math.log10(max));
  const step = [1, 2, 2.5, 5, 10].map((m) => m * pow).find((s) => max / s <= 4) ?? 10 * pow;
  return Math.ceil(max / step) * step;
};

export interface ColumnDatum {
  key: string;
  label: string;
  value: number;
  detail?: string;
}

/** Column chart: one series, 24px columns, hover tooltip, value label on the last column. */
export const ColumnChart: React.FC<{ data: ColumnDatum[]; height?: number; caption: string }> = ({ data, height = 220, caption }) => {
  const [ref, width] = useWidth();
  const [hover, setHover] = useState<number | null>(null);
  const padL = 44;
  const padB = 26;
  const padT = 22;
  const plotW = Math.max(0, width - padL);
  const plotH = height - padB - padT;
  const max = niceMax(Math.max(...data.map((d) => d.value), 0));
  const ticks = [0, 0.25, 0.5, 0.75, 1].map((t) => t * max);
  const slot = data.length ? plotW / data.length : 0;
  const barW = Math.min(24, slot * 0.6);
  const y = (v: number) => padT + plotH - (v / max) * plotH;
  const last = data.length - 1;

  return (
    <div ref={ref} className="relative w-full" style={{ height }}>
      {width > 0 && (
        <svg width={width} height={height} role="img" aria-label={caption} className="block overflow-visible">
          {ticks.map((t) => (
            <g key={t}>
              <line x1={padL} x2={width} y1={y(t)} y2={y(t)} stroke={t === 0 ? '#e2d3c3' : GRID} strokeWidth={1} />
              <text x={padL - 8} y={y(t)} dy="0.32em" textAnchor="end" fontSize={11} fill={MUTED} style={{ fontVariantNumeric: 'tabular-nums' }}>
                {axisNum(t)}
              </text>
            </g>
          ))}
          {data.map((d, i) => {
            const cx = padL + slot * i + slot / 2;
            const h = Math.max(0, plotH - (y(d.value) - padT));
            const r = Math.min(4, h);
            const x0 = cx - barW / 2;
            const top = padT + plotH - h;
            // Rounded data-end, square at the baseline.
            const path = h > 0
              ? `M${x0},${padT + plotH} V${top + r} Q${x0},${top} ${x0 + r},${top} H${x0 + barW - r} Q${x0 + barW},${top} ${x0 + barW},${top + r} V${padT + plotH} Z`
              : '';
            return (
              <g key={d.key}>
                {path && <path d={path} fill={SERIES} opacity={hover === null || hover === i ? 1 : 0.45} style={{ transition: 'opacity 120ms' }} />}
                <text x={cx} y={height - 8} textAnchor="middle" fontSize={11} fill={i === last ? '#231d17' : MUTED} fontWeight={i === last ? 700 : 500}>
                  {d.label}
                </text>
                {i === last && d.value > 0 && (
                  <text x={cx} y={top - 7} textAnchor="middle" fontSize={11} fontWeight={700} fill="#1e1b2e">
                    {axisNum(d.value)}
                  </text>
                )}
                <rect
                  x={padL + slot * i}
                  y={padT}
                  width={slot}
                  height={plotH}
                  fill="transparent"
                  onMouseEnter={() => setHover(i)}
                  onMouseLeave={() => setHover(null)}
                />
              </g>
            );
          })}
        </svg>
      )}
      {hover !== null && data[hover] && (
        <div
          className="glass-strong pointer-events-none absolute z-10 -translate-x-1/2 -translate-y-full rounded-xl px-3 py-2 text-xs whitespace-nowrap"
          style={{ left: padL + slot * hover + slot / 2, top: Math.max(8, y(data[hover].value) - 8) }}
        >
          <div className="font-semibold text-slate-500">{data[hover].label}</div>
          <div className="text-sm font-bold text-slate-900">{lkr(data[hover].value)}</div>
          {data[hover].detail && <div className="text-slate-500">{data[hover].detail}</div>}
        </div>
      )}
      <table className="sr-only">
        <caption>{caption}</caption>
        <tbody>
          {data.map((d) => (
            <tr key={d.key}>
              <th scope="row">{d.label}</th>
              <td>{lkr(d.value)}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
};

export interface BarDatum {
  key: string;
  label: string;
  sub?: string;
  value: number;
  valueText: string;
  icon?: React.ReactNode;
}

/** Ranked horizontal bars: label + value in text ink, magnitude in one hue on a lighter track. */
export const BarList: React.FC<{ data: BarDatum[]; max?: number }> = ({ data, max }) => {
  const top = max ?? Math.max(...data.map((d) => d.value), 1);
  return (
    <ul className="space-y-3.5">
      {data.map((d) => (
        <li key={d.key}>
          <div className="mb-1.5 flex items-center justify-between gap-3 text-sm">
            <div className="flex min-w-0 items-center gap-2">
              {d.icon}
              <span className="truncate font-semibold text-slate-800">{d.label}</span>
              {d.sub && <span className="shrink-0 text-xs text-slate-500">{d.sub}</span>}
            </div>
            <span className="shrink-0 font-semibold text-slate-700 tabular-nums">{d.valueText}</span>
          </div>
          <div className="h-2 rounded-r-[4px] bg-brand-100/80">
            <div className="h-2 rounded-r-[4px]" style={{ width: `${Math.max(1.5, (d.value / top) * 100)}%`, background: SERIES }} />
          </div>
        </li>
      ))}
    </ul>
  );
};
