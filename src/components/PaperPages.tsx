import React, { useLayoutEffect, useMemo, useRef, useState } from 'react';
import type { PaperView } from '../lib/documents';
import { STATUS_LABEL } from '../lib/documents';
import { date, lkr } from '../lib/format';

/* The A4 paper. Fixed sizes and plain colours, so the screen, the printer and the PDF all match. */

const WIDTH = 794;
/** A little under 297 mm, so a printed page never spills onto an empty one. */
const HEIGHT = 1122;
const SIDE = 56;
const money = (n: number) => lkr(n).replace(/^LKR\s*/, '');

const Header: React.FC<{ v: PaperView }> = ({ v: { head } }) => (
  <div style={{ borderBottom: `3px solid ${head.colour}`, paddingBottom: 18, display: 'flex', gap: 20, alignItems: 'center' }}>
    {head.logo && <img src={head.logo} alt="" style={{ maxWidth: 150, maxHeight: 92, objectFit: 'contain', borderRadius: 8 }} />}
    <div style={{ flex: 1, minWidth: 0 }}>
      <div style={{ fontSize: 27, lineHeight: 1.15, fontWeight: 700, color: head.colour }}>{head.name}</div>
      {head.tagline && <div style={{ marginTop: 5, fontSize: 12, color: '#57534e' }}>{head.tagline}</div>}
    </div>
    <div style={{ width: 235, textAlign: 'right', fontSize: 11.5, lineHeight: 1.55, color: '#44403c', overflowWrap: 'anywhere' }}>
      {[head.address, head.phone && `Tel: ${head.phone}`, head.email, head.website, head.regNo && `Reg. / VAT: ${head.regNo}`].filter(Boolean).map((t, i) => (
        <div key={i}>{t}</div>
      ))}
    </div>
  </div>
);

const Footer: React.FC<{ v: PaperView; page: number; pages: number }> = ({ v: { head, number }, page, pages }) => (
  <div style={{ borderTop: `1px solid ${head.colour}`, paddingTop: 10, display: 'flex', gap: 16, justifyContent: 'space-between', fontSize: 11, lineHeight: 1.5, color: '#57534e' }}>
    <div style={{ flex: 1, whiteSpace: 'pre-line' }}>{head.footer}</div>
    <div style={{ whiteSpace: 'nowrap' }}>
      {number} · Page {page} of {pages}
    </div>
  </div>
);

const Meta: React.FC<{ v: PaperView }> = ({ v }) => {
  const p = v.paper;
  const rows: [string, string][] = [
    ['Number', v.number],
    ['Date', date(p.date)],
    ...(p.until ? ([[p.kind === 'invoice' ? 'Pay by' : 'Valid until', date(p.until)]] as [string, string][]) : []),
    ...(p.kind === 'invoice' ? ([['Status', STATUS_LABEL[v.status]]] as [string, string][]) : []),
  ];
  return (
    <div style={{ display: 'flex', justifyContent: 'space-between', gap: 24, padding: '24px 0 20px' }}>
      <div style={{ flex: 1, minWidth: 0, fontSize: 12.5, lineHeight: 1.55 }}>
        <div style={{ color: '#78716c' }}>{p.kind === 'invoice' ? 'Bill to' : 'Prepared for'}</div>
        <div style={{ fontSize: 15, fontWeight: 700 }}>{p.customerName || 'Customer'}</div>
        {p.customerAddress && <div style={{ whiteSpace: 'pre-line' }}>{p.customerAddress}</div>}
        {p.customerPhone && <div>{p.customerPhone}</div>}
        {p.customerEmail && <div>{p.customerEmail}</div>}
      </div>
      <div style={{ width: 270 }}>
        <div style={{ fontSize: 25, lineHeight: 1.2, fontWeight: 700, textAlign: 'right', color: v.head.colour }}>{v.title}</div>
        <div style={{ marginTop: 8, fontSize: 12.5, lineHeight: 1.7 }}>
          {rows.map(([l, r]) => (
            <div key={l} style={{ display: 'flex', justifyContent: 'space-between', gap: 12 }}>
              <span style={{ color: '#78716c' }}>{l}</span>
              <span style={{ fontWeight: 600 }}>{r}</span>
            </div>
          ))}
        </div>
      </div>
    </div>
  );
};

const COLS = [32, undefined, 120, 110, 120];
const cell = (right?: boolean): React.CSSProperties => ({ padding: '8px 8px', verticalAlign: 'top', textAlign: right ? 'right' : 'left' });

const Table: React.FC<{ v: PaperView; rows: number[] }> = ({ v, rows }) => (
  <table style={{ width: '100%', borderCollapse: 'collapse', tableLayout: 'fixed', fontSize: 12.5, lineHeight: 1.4 }}>
    <colgroup>
      {COLS.map((w, i) => (
        <col key={i} style={w ? { width: w } : undefined} />
      ))}
    </colgroup>
    <thead>
      <tr style={{ background: v.head.colour, color: '#ffffff', fontWeight: 700 }}>
        {['#', 'Item', 'Quantity', 'Rate (LKR)', 'Amount (LKR)'].map((h, i) => (
          <th key={h} style={cell(i > 1)}>
            {h}
          </th>
        ))}
      </tr>
    </thead>
    <tbody>
      {rows.map((i) => {
        const l = v.lines[i];
        return (
          <tr key={i} data-row style={{ borderBottom: '1px solid #e7e5e4' }}>
            <td style={{ ...cell(), color: '#78716c' }}>{i + 1}</td>
            <td style={{ ...cell(), overflowWrap: 'anywhere' }}>{l.name}</td>
            <td style={cell(true)}>{l.qty}</td>
            <td style={cell(true)}>{money(l.rate)}</td>
            <td style={{ ...cell(true), fontWeight: 600 }}>{money(l.amount)}</td>
          </tr>
        );
      })}
    </tbody>
  </table>
);

const Ending: React.FC<{ v: PaperView }> = ({ v }) => {
  const { totals: t, head, paper } = v;
  const terms = paper.kind === 'invoice' ? head.invoiceTerms : head.quotationTerms;
  const row = (label: string, value: string, strong = false) => (
    <div style={{ display: 'flex', justifyContent: 'space-between', gap: 16, padding: strong ? '7px 0' : '3px 0', ...(strong && { fontSize: 16, fontWeight: 700, borderTop: `2px solid ${head.colour}`, marginTop: 5 }) }}>
      <span>{label}</span>
      <span>{value}</span>
    </div>
  );
  const block = (title: string, text: string) => (
    <div style={{ marginBottom: 12 }}>
      <div style={{ fontWeight: 700 }}>{title}</div>
      <div style={{ whiteSpace: 'pre-line', color: '#44403c', overflowWrap: 'anywhere' }}>{text}</div>
    </div>
  );
  return (
    <div style={{ paddingTop: 16 }}>
      <div style={{ display: 'flex', gap: 32, alignItems: 'flex-start' }}>
        <div style={{ flex: 1, minWidth: 0, fontSize: 12, lineHeight: 1.5 }}>
          {paper.note && block('Note', paper.note)}
          {paper.kind === 'invoice' && head.bank && block('Bank details', head.bank)}
          {terms && block('Terms', terms)}
        </div>
        <div style={{ width: 270, fontSize: 13, lineHeight: 1.4 }}>
          {row('Subtotal', money(t.subtotal))}
          {t.discount > 0 && row('Discount', `-${money(t.discount)}`)}
          {t.tax > 0 && row('VAT', money(t.tax))}
          {row('Total', lkr(t.total), true)}
          {v.payment && row('Paid by', v.payment)}
          {v.due !== undefined && v.status !== 'cancelled' && row('Balance due', lkr(v.due))}
        </div>
      </div>
      <div style={{ display: 'flex', justifyContent: 'flex-end', marginTop: 22 }}>
        <div style={{ width: 230, textAlign: 'center', fontSize: 12 }}>
          <div style={{ height: 64, display: 'flex', alignItems: 'flex-end', justifyContent: 'center' }}>
            {head.signature && <img src={head.signature} alt="" style={{ maxWidth: 200, maxHeight: 64, objectFit: 'contain' }} />}
          </div>
          <div style={{ borderTop: '1px solid #78716c', marginTop: 4, paddingTop: 5 }}>
            {head.signedBy && <div style={{ fontWeight: 600 }}>{head.signedBy}</div>}
            <div style={{ color: '#78716c' }}>For {head.name}</div>
          </div>
        </div>
      </div>
    </div>
  );
};

const sheet: React.CSSProperties = {
  width: WIDTH,
  boxSizing: 'border-box',
  padding: `44px ${SIDE}px 36px`,
  background: '#ffffff',
  color: '#1c1917',
  fontFamily: 'Arial, "Noto Sans Sinhala", "Iskoola Pota", "Noto Sans Tamil", Latha, sans-serif',
};

/** Shares the lines out over as many pages as they need, from their real heights. */
export const usePageRows = (v: PaperView) => {
  const ref = useRef<HTMLDivElement>(null);
  const [pages, setPages] = useState<number[][]>([v.lines.map((_, i) => i)]);
  useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return;
    const measure = () => {
      const h = (name: string) => el.querySelector<HTMLElement>(`[data-part=${name}]`)!.offsetHeight;
      const rows = [...el.querySelectorAll<HTMLElement>('[data-row]')].map((r) => r.offsetHeight);
      const headRow = el.querySelector('thead')!.offsetHeight;
      const room = HEIGHT - 80 - h('header') - h('footer') - headRow - 24;
      const out: number[][] = [[]];
      let left = room - h('meta');
      rows.forEach((r, i) => {
        if (r > left && out[out.length - 1].length) {
          out.push([]);
          left = room;
        }
        out[out.length - 1].push(i);
        left -= r;
      });
      // The totals and signature stay together, with at least the last line for company.
      if (h('ending') > left) {
        const last = out[out.length - 1];
        out.push(last.length > 1 ? [last.pop()!] : []);
      }
      setPages((old) => (JSON.stringify(old) === JSON.stringify(out) ? old : out));
    };
    measure();
    // Logos and signatures take up space only once they have loaded.
    const images = [...el.querySelectorAll('img')].filter((i) => !i.complete);
    images.forEach((i) => i.addEventListener('load', measure));
    return () => images.forEach((i) => i.removeEventListener('load', measure));
  }, [v]);

  const ruler = (
    <div ref={ref} aria-hidden style={{ position: 'fixed', left: -10000, top: 0, visibility: 'hidden' }}>
      <div style={sheet}>
        <div data-part="header"><Header v={v} /></div>
        <div data-part="meta" style={{ overflow: 'hidden' }}><Meta v={v} /></div>
        <Table v={v} rows={v.lines.map((_, i) => i)} />
        <div data-part="ending" style={{ overflow: 'hidden' }}><Ending v={v} /></div>
        <div data-part="footer"><Footer v={v} page={1} pages={1} /></div>
      </div>
    </div>
  );
  return { pages, ruler };
};

export const PaperPages: React.FC<{ view: PaperView; pages: number[][]; gap?: number }> = ({ view, pages, gap = 0 }) => (
  <>
    {pages.map((rows, n) => (
      <div
        key={n}
        data-page
        style={{ ...sheet, height: HEIGHT, display: 'flex', flexDirection: 'column', overflow: 'hidden', marginTop: n ? gap : 0, breakAfter: n < pages.length - 1 ? 'page' : 'auto' }}
      >
        <Header v={view} />
        {n === 0 ? <Meta v={view} /> : <div style={{ height: 24 }} />}
        {rows.length > 0 && <Table v={view} rows={rows} />}
        {n === pages.length - 1 && <Ending v={view} />}
        <div style={{ flex: 1 }} />
        {view.status === 'cancelled' && (
          <div style={{ textAlign: 'center', fontSize: 28, fontWeight: 700, color: '#b91c1c', paddingBottom: 16 }}>CANCELLED</div>
        )}
        <Footer v={view} page={n + 1} pages={pages.length} />
      </div>
    ))}
  </>
);

/** Shows the pages as wide as the space allows. */
export const PaperPreview: React.FC<{ view: PaperView; pages: number[][] }> = ({ view, pages }) => {
  const box = useRef<HTMLDivElement>(null);
  const [zoom, setZoom] = useState(0.5);
  useLayoutEffect(() => {
    const el = box.current;
    if (!el) return;
    const fit = () => setZoom(Math.min(1, el.clientWidth / WIDTH));
    fit();
    const watch = new ResizeObserver(fit);
    watch.observe(el);
    return () => watch.disconnect();
  }, []);
  const style = useMemo(() => ({ zoom, width: WIDTH, margin: '0 auto' }), [zoom]);
  return (
    <div ref={box} className="paper w-full overflow-hidden">
      <div style={style}>
        <PaperPages view={view} pages={pages} gap={16} />
      </div>
    </div>
  );
};

/** The same paper for a receipt roll. */
export const PaperRoll: React.FC<{ view: PaperView; width: '58mm' | '80mm' }> = ({ view: v, width }) => {
  const p = v.paper;
  const Row = ({ l, r, bold }: { l: string; r: string; bold?: boolean }) => (
    <div style={{ display: 'flex', justifyContent: 'space-between', gap: 8, fontWeight: bold ? 700 : 400 }}>
      <span>{l}</span>
      <span>{r}</span>
    </div>
  );
  const rule = { borderTop: '1px dashed #525252', margin: '8px 0' };
  return (
    <div style={{ width: width === '58mm' ? '52mm' : '76mm', margin: '0 auto', padding: 12, background: '#ffffff', color: '#000000', fontFamily: 'monospace', fontSize: 11, lineHeight: 1.4 }}>
      <div style={{ textAlign: 'center' }}>
        <div style={{ fontSize: 16, fontWeight: 700 }}>{v.head.name}</div>
        <div>{v.head.address}</div>
        <div>Tel: {v.head.phone}</div>
        <div style={{ marginTop: 6, fontSize: 13, fontWeight: 700 }}>{v.title}</div>
      </div>
      <div style={rule} />
      <Row l="Number:" r={v.number} />
      <Row l="Date:" r={date(p.date)} />
      {p.until && <Row l={p.kind === 'invoice' ? 'Pay by:' : 'Valid until:'} r={date(p.until)} />}
      {p.customerName && <Row l="Customer:" r={p.customerName} />}
      <div style={rule} />
      {v.lines.map((l, i) => (
        <div key={i} style={{ marginBottom: 5 }}>
          <div style={{ fontWeight: 700 }}>{l.name}</div>
          <Row l={`${l.qty} @ ${money(l.rate)}`} r={money(l.amount)} />
        </div>
      ))}
      <div style={rule} />
      <Row l="Subtotal:" r={money(v.totals.subtotal)} />
      {v.totals.discount > 0 && <Row l="Discount:" r={`-${money(v.totals.discount)}`} />}
      {v.totals.tax > 0 && <Row l="VAT:" r={money(v.totals.tax)} />}
      <Row l="TOTAL:" r={lkr(v.totals.total)} bold />
      {v.due !== undefined && <Row l="Balance due:" r={money(v.due)} />}
      {p.note && <div style={{ marginTop: 6 }}>Note: {p.note}</div>}
      <div style={rule} />
      <div style={{ textAlign: 'center', whiteSpace: 'pre-line' }}>{v.head.footer}</div>
    </div>
  );
};
