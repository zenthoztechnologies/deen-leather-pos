import React, { useMemo, useState } from 'react';
import JsBarcode from 'jsbarcode';
import { Minus, Plus, Printer, Tag } from 'lucide-react';
import { useStore } from '../../context/StoreContext';
import { lkr } from '../../lib/format';
import { Button, Field, PageHeader, Panel, PrintPortal, Toggle } from '../../components/ui';
import { adminPage } from './shared';

// Render the barcode once to an SVG data URL and reuse it for every label on the sheet.
const barcodeUrl = (value: string) => {
  try {
    const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
    JsBarcode(svg, value, { format: 'CODE128', width: 1.6, height: 38, fontSize: 11, margin: 0, displayValue: true });
    return `data:image/svg+xml;charset=utf-8,${encodeURIComponent(new XMLSerializer().serializeToString(svg))}`;
  } catch {
    return '';
  }
};

export const Labels: React.FC = () => {
  const { products, settings } = useStore();
  const [productId, setProductId] = useState(products[0]?.id ?? '');
  const [count, setCount] = useState(12);
  const [showPrice, setShowPrice] = useState(true);
  const [showName, setShowName] = useState(true);
  const [display, setDisplay] = useState(false);
  const [skuOnly, setSkuOnly] = useState(false);
  const product = products.find((p) => p.id === productId);
  const src = useMemo(() => (product ? barcodeUrl(product.barcode) : ''), [product]);
  const priceWithVat = product ? product.price * (1 + product.taxRate / 100) : 0;

  const label = (key: number) =>
    product && (
      <div key={key} className="flex h-[30mm] w-[50mm] flex-col items-center justify-between overflow-hidden rounded-md bg-white px-2 py-1.5 text-center text-black ring-1 ring-neutral-300">
        {showName && <div className="w-full truncate border-b border-neutral-300 pb-0.5 text-[8px] font-bold tracking-wider uppercase">{settings.businessName}</div>}
        {display && <div className="rounded bg-black px-1 text-[7px] font-bold tracking-wider text-white uppercase">Showroom Sample · Not for sale</div>}
        {/* Privacy mode: the barcode already prints the item code, so the material name is left off. */}
        {!skuOnly && (
          <div className="w-full truncate text-[9px] font-semibold">
            {product.brand} {product.name}
            {product.colour ? ` · ${product.colour}` : ''}
          </div>
        )}
        {src && <img src={src} alt="" className="h-[11mm] max-w-full" />}
        {((showPrice && !display)) && (
          <div className="flex items-center gap-2 text-[11px] font-bold">
            {product.isLengthBased && <span className="rounded border border-black px-1 text-[9px]">Cut to size</span>}
            <span>{lkr(priceWithVat)} / {product.baseUnit}</span>
          </div>
        )}
      </div>
    );

  return (
    <div className={adminPage}>
      <PageHeader
        title="Price labels"
        subtitle="Print barcode stickers for rolls, shelves and hardware packets (50 × 30 mm)."
        actions={
          <Button variant="primary" icon={Printer} onClick={() => window.print()} disabled={!product}>
            Print {count} label{count === 1 ? '' : 's'}
          </Button>
        }
      />
      <div className="grid gap-3 lg:grid-cols-[320px_minmax(0,1fr)] xl:grid-cols-[340px_minmax(0,1fr)]">
        <Panel title="Label details" className="h-fit">
          <div className="space-y-4">
            <Field label="Product">
              <select
                value={productId}
                onChange={(e) => setProductId(e.target.value)}
                className="field"
              >
                {products.map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.brand} – {p.name} ({p.baseUnit})
                  </option>
                ))}
              </select>
            </Field>
            <Field as="div" label="How many labels">
              <div className="flex items-center gap-2">
                <Button size="sm" onClick={() => setCount((c) => Math.max(1, c - 1))} aria-label="Fewer">
                  <Minus className="size-4" />
                </Button>
                <input value={count} onChange={(e) => setCount(Math.min(120, Math.max(1, parseInt(e.target.value) || 1)))} inputMode="numeric" className="field text-center font-bold" />
                <Button size="sm" onClick={() => setCount((c) => Math.min(120, c + 1))} aria-label="More">
                  <Plus className="size-4" />
                </Button>
              </div>
            </Field>
            <div className="space-y-3 border-t border-brand-100/70 pt-4">
              <Toggle checked={showPrice} onChange={setShowPrice} label="Show price" description="Price shown includes VAT" />
              <Toggle checked={showName} onChange={setShowName} label="Show shop name" />
              <Toggle checked={display} onChange={setDisplay} label="Showroom sample" description="Marks the material sample or roll as not for sale" />
              <Toggle checked={skuOnly} onChange={setSkuOnly} label="SKU / Code Only (Privacy Mode)" description="Prints only the product code/barcode without disclosing full material name" />
            </div>
          </div>
        </Panel>
        <Panel title="Preview" subtitle={product ? `${product.brand} ${product.name}` : undefined}>
          {product ? (
            <div className="paper flex flex-wrap justify-center gap-3 rounded-2xl bg-slate-100/70 p-3 sm:justify-start sm:p-4">{Array.from({ length: Math.min(count, 24) }, (_, i) => label(i))}</div>
          ) : (
            <p className="text-sm text-slate-500">
              <Tag className="mr-1 inline size-4" />
              Add a product first.
            </p>
          )}
          {count > 24 && <p className="mt-2 text-xs text-slate-500">Showing 24 of {count}. All {count} will print.</p>}
        </Panel>
      </div>
      {product && (
        <PrintPortal>
          <div className="flex flex-wrap gap-[2mm]">{Array.from({ length: count }, (_, i) => label(i))}</div>
        </PrintPortal>
      )}
    </div>
  );
};
