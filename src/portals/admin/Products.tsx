import React, { useDeferredValue, useMemo, useState } from 'react';
import {
  ArrowLeftRight,
  Check,
  Download,
  FileSpreadsheet,
  Boxes,
  Camera,
  Image,
  Layers,
  PackagePlus,
  Pencil,
  Plus,
  Ruler,
  Search,
  Trash2,
  Upload,
} from 'lucide-react';
import type { Category, MeasurementUnit, Product } from '../../types/pos';
import { CATEGORIES } from '../../types/pos';
import { keepUpload, uploadPhoto } from '../../lib/auth';
import { useActions, useStore } from '../../context/StoreContext';
import { date, lkr, lkrCompact } from '../../lib/format';
import { unitLabel, unitShort } from '../../lib/conversions';
import { Badge, Button, cx, EmptyState, Field, IconButton, Modal, PageHeader, Panel, ProductImage, Segmented, useToast } from '../../components/ui';
import { adminPage, downloadCsv, useShopView } from './shared';
import { StockLink } from './StockLink';
import { reorderLevelOf } from '../../lib/purchasing';


const UNITS: { id: MeasurementUnit; label: string }[] = [
  { id: 'meter', label: 'Meter (m)' },
  { id: 'yard', label: 'Yard (yd)' },
  { id: 'foot', label: 'Foot (ft)' },
  { id: 'sq.ft', label: 'Sq.Ft (sq.ft)' },
  { id: 'roll', label: 'Roll (roll)' },
  { id: 'sheet', label: 'Sheet (sheet)' },
  { id: 'can', label: 'Can / Tin (can)' },
  { id: 'spool', label: 'Spool / Cone (spool)' },
  { id: 'pkt', label: 'Packet (pkt)' },
  { id: 'pcs', label: 'Piece (pcs)' },
  { id: 'noz', label: 'Numbers (nos)' },
  { id: 'dozen', label: 'Dozen (dz)' },
  { id: 'bundle', label: 'Bundle' },
  { id: 'set', label: 'Set' },
];

/** Shrinks a photo to at most 480 px wide JPEG so it stays small enough to store on the device. */
const resizePhoto = (file: File): Promise<string> =>
  new Promise((resolve, reject) => {
    const url = URL.createObjectURL(file);
    const img = new window.Image();
    img.onload = () => {
      const scale = Math.min(1, 480 / img.width);
      const canvas = document.createElement('canvas');
      canvas.width = Math.round(img.width * scale);
      canvas.height = Math.round(img.height * scale);
      canvas.getContext('2d')!.drawImage(img, 0, 0, canvas.width, canvas.height);
      URL.revokeObjectURL(url);
      resolve(canvas.toDataURL('image/jpeg', 0.72));
    };
    img.onerror = () => {
      URL.revokeObjectURL(url);
      reject(new Error('Not an image'));
    };
    img.src = url;
  });


/* ---------- Bulk CSV Import Modal ---------- */


interface CsvImportModalProps {
  open: boolean;
  onClose: () => void;
  onImport: (products: Product[]) => void;
  existingProducts: Product[];
}

const CsvImportModal: React.FC<CsvImportModalProps> = ({ open, onClose, onImport, existingProducts }) => {
  const [file, setFile] = useState<File | null>(null);
  const [parsedList, setParsedList] = useState<Product[]>([]);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  if (!open) return null;

  const downloadSampleTemplate = () => {
    downloadCsv('deen-leather-product-template.csv', [
      [
        'Name',
        'Brand',
        'Category',
        'BaseUnit',
        'Price',
        'CostPrice',
        'StockDeenLeather',
        'StockLibertyRexine',
        'StockWarehouse',
        'Barcode',
        'PackQuantity',
        'Colour',
        'MaterialType',
      ],
      [
        'Premium Buffalo Rexine 1.2mm',
        'Deen Milano',
        'Upholstery & Sofa',
        'meter',
        '2850',
        '1900',
        '45',
        '30',
        '120',
        'REX-8812',
        '',
        'Chestnut Brown',
        'Artificial Rexine',
      ],
      [
        'Grass Carpet 35mm Landscape',
        'Royal Turf Green',
        'Carpets & Mats',
        'meter',
        '3200',
        '2100',
        '25',
        '15',
        '80',
        'CPT-3501',
        '',
        'Autumn Green',
        'High UV Synthetic Turf',
      ],
      [
        'Heavy Helmet Buckle Clips (Pkt 10)',
        'Apex Hardware',
        'Clips & Hardware',
        'pkt',
        '650',
        '380',
        '50',
        '40',
        '200',
        'HLM-009',
        '10',
        'Matte Black',
        'Reinforced Polymer',
      ],
    ], false);
  };

  const handleFileChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const f = e.target.files?.[0];
    if (!f) return;
    setFile(f);
    setErrorMsg(null);
    setParsedList([]);

    const reader = new FileReader();
    reader.onload = (event) => {
      try {
        const text = event.target?.result as string;
        const lines = text.split(/\r?\n/).filter((l) => l.trim().length > 0);
        if (lines.length < 2) {
          setErrorMsg('CSV must contain a header row and at least one data row.');
          return;
        }

        // Parse CSV helper handling quoted values
        const parseRow = (line: string): string[] => {
          const res: string[] = [];
          let current = '';
          let inQuotes = false;
          for (let i = 0; i < line.length; i++) {
            const ch = line[i];
            if (ch === '"') {
              inQuotes = !inQuotes;
            } else if (ch === ',' && !inQuotes) {
              res.push(current.trim());
              current = '';
            } else {
              current += ch;
            }
          }
          res.push(current.trim());
          return res;
        };

        const headers = parseRow(lines[0]).map((h) => h.toLowerCase().replace(/[^a-z0-9]/g, ''));
        const productsToImport: Product[] = [];
        const skipped: string[] = [];

        for (let i = 1; i < lines.length; i++) {
          const row = parseRow(lines[i]);
          if (row.length === 0 || !row[0]) continue;

          const getVal = (colName: string): string => {
            const idx = headers.findIndex((h) => h.includes(colName.toLowerCase()));
            return idx >= 0 && idx < row.length ? row[idx] : '';
          };

          const name = getVal('name');
          const price = parseFloat(getVal('price')) || 0;
          if (!name || price <= 0) {
            skipped.push(`Row ${i + 1}: needs a name and a price above 0`);
            continue;
          }

          const unitText = (getVal('baseunit') || getVal('unit')).toLowerCase();
          if (unitText && !UNITS.some((u) => u.id === unitText)) {
            skipped.push(`Row ${i + 1}: unknown unit "${unitText}"`);
            continue;
          }
          const barcodeText = getVal('barcode');

          // A row matching an existing product (same barcode, or same name) updates it: blank cells keep what is there.
          const existing = existingProducts.find(
            (p) => (barcodeText && p.barcode === barcodeText) || p.name.toLowerCase() === name.toLowerCase()
          );
          const baseUnit = (unitText || existing?.baseUnit || 'meter') as MeasurementUnit;
          const isLength = ['meter', 'yard', 'foot', 'sq.ft'].includes(baseUnit);
          const num = (col: string) => {
            const v = parseFloat(getVal(col));
            return Number.isFinite(v) && v >= 0 ? v : undefined;
          };
          const stockCell = (outletId: string, ...cols: string[]) =>
            cols.map(num).find((v) => v !== undefined) ?? existing?.stock[outletId] ?? 0;

          productsToImport.push({
            ...existing,
            id: existing ? existing.id : `prd-csv-${Date.now().toString(36)}-${i}`,
            name,
            brand: getVal('brand') || existing?.brand || 'Deen Exclusive',
            category: (CATEGORIES.find((c) => c.toLowerCase() === getVal('category').toLowerCase()) ||
              existing?.category ||
              'Upholstery & Sofa') as Category,
            baseUnit,
            isLengthBased: isLength,
            price,
            costPrice: num('cost') ?? existing?.costPrice ?? Math.round(price * 0.7),
            packQuantity: parseInt(getVal('pack')) || existing?.packQuantity,
            colour: getVal('colour') || getVal('color') || existing?.colour,
            materialType: getVal('material') || existing?.materialType,
            barcode: barcodeText || existing?.barcode || `BC-${Date.now().toString().slice(-6)}-${i}`,
            taxRate: existing?.taxRate ?? 0,
            stock: {
              ...existing?.stock,
              'store-kcc': stockCell('store-kcc', 'deenleather', 'senanayake', 'dsv', 'kcc'),
              'store-katugastota': stockCell('store-katugastota', 'libertyrexine', 'katugastota', 'ktg'),
              'store-warehouse': stockCell('store-warehouse', 'warehouse', 'wh'),
            },
            image: existing?.image ?? '',
            description: existing?.description ?? `Imported from CSV on ${new Date().toLocaleDateString()}`,
          });
        }

        setParsedList(productsToImport);
        if (productsToImport.length === 0) {
          setErrorMsg(['No valid products found.', ...skipped.slice(0, 5)].join(' '));
        } else if (skipped.length > 0) {
          setErrorMsg(`${skipped.length} row(s) skipped. ${skipped.slice(0, 5).join('. ')}`);
        }
      } catch (err) {
        setErrorMsg('Failed to parse CSV file. Please check format.');
      }
    };
    reader.readAsText(f);
  };

  const handleApply = () => {
    if (parsedList.length === 0) return;
    onImport(parsedList);
    if (file) keepUpload(file);
    setFile(null);
    setParsedList([]);
    setErrorMsg(null);
    onClose();
  };

  return (
    <Modal
      open={open}
      onClose={onClose}
      title="Bulk Product Import from Sheet / CSV"
      subtitle="Upload an Excel CSV file to add or update multiple products at once"
      icon={FileSpreadsheet}
      width="max-w-2xl"
      footer={
        <div className="flex items-center justify-between w-full">
          <Button variant="secondary" size="sm" icon={Download} onClick={downloadSampleTemplate}>
            Download CSV Template
          </Button>

          <div className="flex items-center gap-2">
            <Button variant="ghost" onClick={onClose}>
              Cancel
            </Button>
            <Button
              variant="primary"
              disabled={parsedList.length === 0}
              onClick={handleApply}
              icon={Check}
            >
              Import {parsedList.length} Products
            </Button>
          </div>
        </div>
      }
    >
      <div className="space-y-4">
        {/* Upload box */}
        <div className="rounded-2xl border-2 border-dashed border-brand-200 bg-brand-50/40 p-6 text-center hover:border-brand-400 transition-colors">
          <FileSpreadsheet className="size-10 text-brand-600 mx-auto mb-2" />
          <p className="text-sm font-bold text-slate-800">
            {file ? file.name : 'Choose a .CSV file from your computer'}
          </p>
          <p className="text-xs text-slate-500 mt-1 mb-3">
            Supports columns: Name, Brand, Category, BaseUnit, Price, CostPrice, Stock, Barcode
          </p>
          <input
            type="file"
            accept=".csv"
            onChange={handleFileChange}
            className="text-xs text-slate-600 file:mr-3 file:py-1.5 file:px-3 file:rounded-xl file:border-0 file:text-xs file:font-semibold file:bg-brand-600 file:text-white hover:file:bg-brand-700 cursor-pointer"
          />
        </div>

        {errorMsg && (
          <div className="rounded-xl bg-rose-50 p-3 text-xs font-semibold text-rose-700 ring-1 ring-rose-200">
            {errorMsg}
          </div>
        )}

        {/* Parsed list preview */}
        {parsedList.length > 0 && (
          <div className="space-y-2">
            <div className="flex items-center justify-between text-xs font-bold text-slate-700">
              <span>Preview ({parsedList.length} items ready to import):</span>
              <span className="text-emerald-700">Validation Passed</span>
            </div>

            <div className="max-h-60 overflow-y-auto divide-y divide-slate-100 rounded-xl bg-white ring-1 ring-slate-200 text-xs">
              {parsedList.slice(0, 10).map((p, idx) => (
                <div key={idx} className="flex items-center justify-between p-2.5 hover:bg-slate-50">
                  <div>
                    <span className="font-bold text-slate-900">{p.name}</span>
                    <span className="ml-2 text-slate-500">
                      ({p.brand} · {p.category} · {p.baseUnit})
                    </span>
                  </div>
                  <div className="space-x-3 text-right">
                    <span className="font-bold text-slate-900">{lkr(p.price)}</span>
                    <span className="text-[11px] text-slate-500 font-mono">{p.barcode}</span>
                  </div>
                </div>
              ))}
              {parsedList.length > 10 && (
                <div className="p-2 text-center text-xs text-slate-400 bg-slate-50">
                  ... and {parsedList.length - 10} more products
                </div>
              )}
            </div>
          </div>
        )}
      </div>
    </Modal>
  );
};

/* ---------- Add / Edit Product Modal ---------- */

const ProductForm: React.FC<{ product: Product | null; onClose: () => void }> = ({ product, onClose }) => {
  const { saveProduct, deleteProduct } = useActions();
  const { outlets, products, suppliers, goodsReceipts, settings } = useStore();
  const toast = useToast();

  const [f, setF] = useState(() => ({
    name: product?.name ?? '',
    brand: product?.brand ?? '',
    category: product?.category ?? ('Upholstery & Sofa' as Category),
    materialType: product?.materialType ?? '',
    colour: product?.colour ?? '',
    baseUnit: product?.baseUnit ?? ('meter' as MeasurementUnit),
    isLengthBased: product?.isLengthBased ?? true,
    packQuantity: product?.packQuantity ? String(product.packQuantity) : '',
    barcode: product?.barcode ?? '',
    price: product ? String(product.price) : '',
    costPrice: product ? String(product.costPrice) : '',
    image: product?.image ?? '',
    imageUrl: product?.imageUrl ?? '',
    taxRate: String(product?.taxRate ?? 0),
    reorderLevel: product?.reorderLevel !== undefined ? String(product.reorderLevel) : '',
    reorderQty: product?.reorderQty !== undefined ? String(product.reorderQty) : '',
    supplierId: product?.supplierId ?? '',
  }));

  const [confirmDelete, setConfirmDelete] = useState(false);
  const set = <K extends keyof typeof f>(k: K, v: (typeof f)[K]) => setF((s) => ({ ...s, [k]: v }));

  const price = parseFloat(f.price) || 0;
  const cost = parseFloat(f.costPrice) || 0;
  const margin = price > 0 ? ((price - cost) / price) * 100 : 0;

  // Price history: what this product cost on its most recent deliveries.
  const recentCosts = product
    ? goodsReceipts
        .flatMap((g) => g.lines.filter((l) => l.productId === product.id).map((l) => ({ grn: g, line: l })))
        .slice(0, 5)
    : [];
  // Barcodes must be unique, otherwise scanning at the till would pick the wrong item.
  const barcodeTaken = f.barcode.trim() ? products.find((p) => p.barcode === f.barcode.trim() && p.id !== product?.id) : undefined;
  const nameTaken = products.find(
    (p) =>
      p.id !== product?.id &&
      p.name.trim().toLowerCase() === f.name.trim().toLowerCase() &&
      p.brand.trim().toLowerCase() === f.brand.trim().toLowerCase() &&
      (p.colour ?? '').trim().toLowerCase() === f.colour.trim().toLowerCase()
  );
  const valid = f.name.trim() && f.brand.trim() && price > 0 && !barcodeTaken && !nameTaken;

  const save = (e: React.FormEvent) => {
    e.preventDefault();
    if (!valid) return;

    saveProduct({
      id: product?.id ?? `prd-${Date.now().toString(36)}`,
      name: f.name.trim(),
      brand: f.brand.trim(),
      category: f.category,
      materialType: f.materialType.trim() || undefined,
      colour: f.colour.trim() || undefined,
      baseUnit: f.baseUnit,
      isLengthBased: f.isLengthBased,
      packQuantity: f.packQuantity ? parseInt(f.packQuantity) : undefined,
      reorderLevel: f.reorderLevel.trim() ? Math.max(0, parseFloat(f.reorderLevel) || 0) : undefined,
      reorderQty: f.reorderQty.trim() ? Math.max(0, parseFloat(f.reorderQty) || 0) : undefined,
      supplierId: f.supplierId || undefined,
      barcode: f.barcode.trim() || `79${Date.now().toString().slice(-10)}`,
      price,
      costPrice: cost,
      taxRate: Number(f.taxRate) || 0,
      image: f.image,
      imageUrl: f.imageUrl.trim() || undefined,
      stock: product?.stock ?? Object.fromEntries(outlets.map((o) => [o.id, 0])),
    });

    toast(product ? 'Product updated' : 'New product added');
    onClose();
  };

  return (
    <Modal
      open
      onClose={onClose}
      title={product ? 'Edit Material / Product' : 'New Material or Product'}
      icon={product ? Pencil : Plus}
      width="max-w-2xl"
    >
      <form id="product-form" onSubmit={save} className="grid gap-3 sm:grid-cols-2">
        <Field label="Product Name" className="sm:col-span-2">
          <input
            required
            value={f.name}
            onChange={(e) => set('name', e.target.value)}
            className="field"
            placeholder="e.g. Grass Carpet 10mm (Landscape Green)"
          />
          {nameTaken && (
            <span className="mt-1 block text-xs font-semibold text-rose-600">
              This product (same name, brand and colour) already exists.
            </span>
          )}
        </Field>

        <Field label="Brand / Manufacturer">
          <input
            required
            value={f.brand}
            onChange={(e) => set('brand', e.target.value)}
            className="field"
            placeholder="e.g. Royal Turf / Dunlop / YKK / Deen Craft"
          />
        </Field>

        <Field label="Category">
          <select
            value={f.category}
            onChange={(e) => set('category', e.target.value as Category)}
            className="field"
          >
            {CATEGORIES.map((c) => (
              <option key={c}>{c}</option>
            ))}
          </select>
        </Field>

        <Field label="Material Composition / Type">
          <input
            value={f.materialType}
            onChange={(e) => set('materialType', e.target.value)}
            className="field"
            placeholder="e.g. PU Synthetic Leather / 100% Polypropylene"
          />
        </Field>

        <Field label="Colour / Shade">
          <input
            value={f.colour}
            onChange={(e) => set('colour', e.target.value)}
            className="field"
            placeholder="e.g. Natural Green / Mocha Tan / Jet Black"
          />
        </Field>

        <Field label="Base Pricing & Stock Unit">
          <select
            value={f.baseUnit}
            onChange={(e) => {
              const u = e.target.value as MeasurementUnit;
              set('baseUnit', u);
              set('isLengthBased', ['meter', 'yard', 'foot', 'sq.ft'].includes(u));
            }}
            className="field font-bold"
          >
            {UNITS.map((u) => (
              <option key={u.id} value={u.id}>
                {u.label}
              </option>
            ))}
          </select>
        </Field>

        <div className="flex items-center sm:pt-6">
          <label className="flex items-center gap-2 cursor-pointer text-xs font-semibold text-slate-700">
            <input
              type="checkbox"
              checked={f.isLengthBased}
              onChange={(e) => set('isLengthBased', e.target.checked)}
              className="rounded border-slate-300 text-brand-600 focus:ring-brand-500"
            />
            <span>Can be cut & billed in feet, yards, or inches</span>
          </label>
        </div>

        {f.baseUnit === 'pkt' && (
          <Field label="Pieces per Packet (Optional)">
            <input
              type="number"
              value={f.packQuantity}
              onChange={(e) => set('packQuantity', e.target.value)}
              className="field"
              placeholder="e.g. 100 pcs per pkt for curtain hooks"
            />
          </Field>
        )}

        <Field label="Barcode / SKU">
          <input
            value={f.barcode}
            onChange={(e) => set('barcode', e.target.value)}
            className="field font-mono"
            placeholder="Leave empty to auto-generate"
          />
          {barcodeTaken && <span className="mt-1 block text-xs font-semibold text-rose-600">Already used by {barcodeTaken.name}.</span>}
        </Field>

        <Field label="VAT">
          <select value={f.taxRate} onChange={(e) => set('taxRate', e.target.value)} className="field">
            <option value="0">No VAT (0%)</option>
            <option value="18">VAT 18%</option>
          </select>
        </Field>

        <div className="grid gap-3 rounded-2xl bg-white/50 p-3 ring-1 ring-brand-100 sm:col-span-2 sm:grid-cols-3">
          <Field label="Preferred supplier" className="sm:col-span-3">
            <select value={f.supplierId} onChange={(e) => set('supplierId', e.target.value)} className="field">
              <option value="">— None —</option>
              {suppliers.map((sp) => (
                <option key={sp.id} value={sp.id}>
                  {sp.name}
                </option>
              ))}
            </select>
          </Field>
          <Field label="Reorder level" hint={`Default ${settings.lowStockLevel}`}>
            <input
              type="number"
              step="any"
              min="0"
              value={f.reorderLevel}
              onChange={(e) => set('reorderLevel', e.target.value)}
              className="field"
              placeholder={String(settings.lowStockLevel)}
            />
          </Field>
          <Field label="Usual order qty" hint="Optional" className="sm:col-span-2">
            <input
              type="number"
              step="any"
              min="0"
              value={f.reorderQty}
              onChange={(e) => set('reorderQty', e.target.value)}
              className="field"
              placeholder={`Suggested automatically (${unitLabel(f.baseUnit)})`}
            />
          </Field>
          {recentCosts.length > 0 && (
            <div className="sm:col-span-3">
              <div className="mb-1 text-xs font-semibold text-slate-600">Recent purchase costs</div>
              <ul className="divide-y divide-brand-100/60 rounded-xl bg-white/70 text-xs ring-1 ring-brand-100/70">
                {recentCosts.map(({ grn, line }, i) => (
                  <li key={grn.id + i} className="flex items-center justify-between gap-2 px-3 py-1.5">
                    <span className="min-w-0 truncate text-slate-600">
                      {date(grn.createdAt)} · {grn.supplierName}
                    </span>
                    <span className="shrink-0 font-semibold text-slate-800 tabular-nums">
                      {lkr(line.unitCost)} × {line.qty}
                    </span>
                  </li>
                ))}
              </ul>
            </div>
          )}
        </div>

        <Field label={`Selling Price (LKR per ${f.baseUnit})`}>
          <input
            required
            type="number"
            step="any"
            value={f.price}
            onChange={(e) => set('price', e.target.value)}
            className="field font-bold text-slate-900"
            placeholder="0.00"
          />
        </Field>

        <Field
          label={`Cost Price (LKR per ${f.baseUnit})`}
          hint={price > 0 ? `${margin.toFixed(0)}% gross margin` : undefined}
        >
          <input
            type="number"
            step="any"
            value={f.costPrice}
            onChange={(e) => set('costPrice', e.target.value)}
            className="field font-bold"
            placeholder="0.00"
          />
        </Field>

        {/* Product photo */}
        <div className="sm:col-span-2 space-y-2">
          <div className="flex flex-wrap items-center gap-3 rounded-2xl bg-white/50 p-3 ring-1 ring-brand-100">
            <div className="flex size-20 shrink-0 items-center justify-center overflow-hidden rounded-xl bg-amber-50 ring-1 ring-brand-100">
              <ProductImage src={f.imageUrl.trim() || undefined} alt={f.name} />
            </div>
            <div className="min-w-0 flex-1 space-y-2">
              <div className="flex flex-wrap gap-2">
                <label className="inline-flex h-8 cursor-pointer items-center gap-1.5 rounded-xl border border-brand-100 bg-white/80 px-3 text-xs font-semibold text-slate-700 shadow-sm hover:bg-white">
                  <Camera className="size-3.5" />
                  {f.imageUrl ? 'Change photo' : 'Upload photo'}
                  <input
                    type="file"
                    accept="image/*"
                    className="sr-only"
                    onChange={async (e) => {
                      const file = e.target.files?.[0];
                      e.target.value = '';
                      if (!file) return;
                      try {
                        set('imageUrl', await uploadPhoto(await resizePhoto(file), f.name.trim() || 'Product'));
                      } catch {
                        toast('That file is not a photo', 'error');
                      }
                    }}
                  />
                </label>
                {f.imageUrl && (
                  <Button type="button" size="sm" variant="ghost" icon={Trash2} onClick={() => set('imageUrl', '')}>
                    Remove photo
                  </Button>
                )}
              </div>
              <input
                value={f.imageUrl.startsWith('data:') ? '' : f.imageUrl}
                onChange={(e) => set('imageUrl', e.target.value)}
                className="field h-9 text-xs"
                placeholder={f.imageUrl.startsWith('data:') ? 'Uploaded photo in use' : 'Or paste an image link (https://…)'}
              />
            </div>
          </div>
        </div>

        {/* Modal Footer Actions */}
        <div className="mt-4 flex flex-wrap items-center justify-between gap-2 border-t border-brand-100/70 pt-4 sm:col-span-2">
          {product ? (
            <Button
              type="button"
              variant="danger"
              icon={Trash2}
              onClick={() => setConfirmDelete(true)}
            >
              Delete
            </Button>
          ) : (
            <div />
          )}

          <div className="flex items-center gap-2">
            <Button type="button" variant="ghost" onClick={onClose}>
              Cancel
            </Button>
            <Button type="submit" variant="primary" disabled={!valid}>
              {product ? 'Save Changes' : 'Create Product'}
            </Button>
          </div>
        </div>
      </form>

      {/* Delete Confirmation */}
      <Modal
        open={confirmDelete}
        onClose={() => setConfirmDelete(false)}
        title="Delete this material?"
        icon={Trash2}
        width="max-w-sm"
        footer={
          <>
            <Button variant="ghost" onClick={() => setConfirmDelete(false)}>
              Cancel
            </Button>
            <Button
              variant="danger"
              onClick={() => {
                if (product) deleteProduct(product.id);
                toast('Product deleted');
                onClose();
              }}
            >
              Delete
            </Button>
          </>
        }
      >
        <p className="text-sm text-slate-600">
          This will permanently remove "{product?.name}" from your catalog.
        </p>
      </Modal>
    </Modal>
  );
};

/* ---------- Stock Adjustment & Inter-Branch Transfer Modal ---------- */

const StockModal: React.FC<{ product: Product | null; onClose: () => void }> = ({ product, onClose }) => {
  const { outlets } = useStore();
  const { addStock, setStock, transferStock } = useActions();
  const toast = useToast();

  const [mode, setMode] = useState<'adjust' | 'transfer'>('adjust');
  const [outletId, setOutletId] = useState(outlets[0]?.id || 'store-kcc');
  const [qty, setQty] = useState('');
  const [reason, setReason] = useState('Stock arrival / Supplier Delivery');
  const [fromStore, setFromStore] = useState(outlets[0]?.id || 'store-kcc');
  const [toStore, setToStore] = useState(outlets[1]?.id || 'store-katugastota');

  if (!product) return null;

  const handleAdjust = (e: React.FormEvent) => {
    e.preventDefault();
    const amount = parseFloat(qty) || 0;
    if (amount === 0) return;
    addStock(product.id, outletId, amount);
    toast(`Stock updated: ${amount > 0 ? `+${amount}` : amount} ${product.baseUnit}s`);
    onClose();
  };

  const handleTransfer = (e: React.FormEvent) => {
    e.preventDefault();
    const amount = parseFloat(qty) || 0;
    if (amount <= 0 || fromStore === toStore) return;
    const ok = transferStock(product.id, fromStore, toStore, amount);
    if (ok) {
      toast(`Transferred ${amount} ${product.baseUnit}s successfully`);
      onClose();
    } else {
      toast('Not enough stock in source store', 'error');
    }
  };

  return (
    <Modal open onClose={onClose} title={`Stock: ${product.name}`} icon={Boxes} width="max-w-md">
      <div className="space-y-4">
        {/* Branch stock chips */}
        <div className="grid grid-cols-3 gap-2">
          {outlets.map((o) => (
            <div key={o.id} className="tile min-w-0 rounded-xl p-2.5 text-center">
              <div className="truncate text-[11px] font-semibold text-slate-500">{o.shortName}</div>
              <div className="text-lg font-bold text-slate-900">
                {product.stock[o.id] ?? 0}
              </div>
              <div className="text-[10px] text-slate-400">{unitLabel(product.baseUnit)}</div>
            </div>
          ))}
        </div>

        <Segmented
          size="sm"
          className="w-full"
          value={mode}
          onChange={(m) => setMode(m as any)}
          options={[
            { value: 'adjust', label: 'Stock In / Out' },
            { value: 'transfer', label: 'Transfer between stores' },
          ]}
        />

        {mode === 'adjust' ? (
          <form onSubmit={handleAdjust} className="space-y-3">
            <Field label="Store Location">
              <select
                value={outletId}
                onChange={(e) => setOutletId(e.target.value)}
                className="field"
              >
                {outlets.map((o) => (
                  <option key={o.id} value={o.id}>
                    {o.shortName}
                  </option>
                ))}
              </select>
            </Field>

            <Field label={`Quantity to Add (+) or Deduct (-) in ${product.baseUnit}s`}>
              <input
                type="number"
                step="any"
                value={qty}
                onChange={(e) => setQty(e.target.value)}
                placeholder="e.g. 50 or -5"
                className="field font-bold text-lg"
                autoFocus
              />
            </Field>

            <Field label="Reason / Notes">
              <select
                value={reason}
                onChange={(e) => setReason(e.target.value)}
                className="field"
              >
                <option>Stock arrival / Supplier Delivery</option>
                <option>Damage / Wastage / Cutting Loss</option>
                <option>Physical Audit Count Adjustment</option>
                <option>Customer Return</option>
              </select>
            </Field>

            <div className="flex justify-end gap-2 pt-2">
              <Button type="button" variant="ghost" onClick={onClose}>
                Cancel
              </Button>
              <Button type="submit" variant="primary">
                Update Stock
              </Button>
            </div>
          </form>
        ) : (
          <form onSubmit={handleTransfer} className="space-y-3">
            <div className="grid grid-cols-2 gap-3">
              <Field label="From Store">
                <select
                  value={fromStore}
                  onChange={(e) => setFromStore(e.target.value)}
                  className="field"
                >
                  {outlets.map((o) => (
                    <option key={o.id} value={o.id}>
                      {o.shortName} ({product.stock[o.id] ?? 0})
                    </option>
                  ))}
                </select>
              </Field>

              <Field label="To Store">
                <select
                  value={toStore}
                  onChange={(e) => setToStore(e.target.value)}
                  className="field"
                >
                  {outlets.map((o) => (
                    <option key={o.id} value={o.id}>
                      {o.shortName} ({product.stock[o.id] ?? 0})
                    </option>
                  ))}
                </select>
              </Field>
            </div>

            <Field label={`Transfer Quantity (${product.baseUnit}s)`}>
              <input
                type="number"
                step="any"
                value={qty}
                onChange={(e) => setQty(e.target.value)}
                placeholder="e.g. 10"
                className="field font-bold text-lg"
                autoFocus
              />
            </Field>

            <div className="flex justify-end gap-2 pt-2">
              <Button type="button" variant="ghost" onClick={onClose}>
                Cancel
              </Button>
              <Button type="submit" variant="primary">
                Confirm Transfer
              </Button>
            </div>
          </form>
        )}
      </div>
    </Modal>
  );
};

/* ---------- Main Products Page ---------- */

export const Products: React.FC<{ initialLowOnly?: boolean }> = ({ initialLowOnly = false }) => {
  const store = useShopView();
  const [isImportOpen, setIsImportOpen] = useState(false);
  const { products, outlets: places, settings } = useStore();
  // With a shop chosen: that shop, and the warehouse it is filled from.
  const outlets = useMemo(() => places.filter((o) => store === 'all' || o.id === store || o.isWarehouse), [places, store]);
  const { bulkUpsertProducts } = useActions();
  const toast = useToast();
  const [q, setQ] = useState('');
  const [category, setCategory] = useState<string>('All');
  const [lowOnly, setLowOnly] = useState(initialLowOnly);
  const [editing, setEditing] = useState<Product | null>(null);
  const [isNew, setIsNew] = useState(false);
  const [stockProduct, setStockProduct] = useState<Product | null>(null);

  const dq = useDeferredValue(q.trim().toLowerCase());

  const filtered = useMemo(() => {
    return products.filter((p) => {
      const matchQ =
        !dq ||
        p.name.toLowerCase().includes(dq) ||
        p.brand.toLowerCase().includes(dq) ||
        p.barcode.includes(dq) ||
        p.materialType?.toLowerCase().includes(dq) ||
        p.colour?.toLowerCase().includes(dq);

      const matchCat = category === 'All' || p.category === category;

      let matchLow = true;
      if (lowOnly) {
        matchLow = outlets
          .filter((o) => !o.isWarehouse)
          .some((o) => (p.stock[o.id] ?? 0) <= reorderLevelOf(p, settings));
      }

      return matchQ && matchCat && matchLow;
    });
  }, [products, dq, category, lowOnly, outlets, settings]);

  const retail = useMemo(() => outlets.filter((o) => !o.isWarehouse), [outlets]);

  const handleExportCatalog = () => {
    downloadCsv(
      `deen-leather-catalog-${new Date().toISOString().slice(0, 10)}.csv`,
      [
        [
          'ID',
          'Name',
          'Brand',
          'Category',
          'BaseUnit',
          'Price (LKR)',
          'CostPrice (LKR)',
          'Stock Deen Leather',
          'Stock Liberty Rexine',
          'Stock Warehouse',
          'Barcode',
          'PackQuantity',
          'Colour',
          'MaterialType',
        ],
        ...products.map((p) => [
          p.id,
          p.name,
          p.brand,
          p.category,
          p.baseUnit,
          String(p.price),
          String(p.costPrice),
          String(p.stock['store-kcc'] ?? 0),
          String(p.stock['store-katugastota'] ?? 0),
          String(p.stock['store-warehouse'] ?? 0),
          p.barcode,
          String(p.packQuantity || ''),
          p.colour || '',
          p.materialType || '',
        ]),
      ]
    );
  };

  const totalCatalogValue = useMemo(() => {
    return products.reduce((acc, p) => {
      const totalUnits = store === 'all' ? Object.values(p.stock).reduce((s, count) => s + count, 0) : (p.stock[store] ?? 0);
      return acc + totalUnits * p.price;
    }, 0);
  }, [products, store]);

  return (
    <div className={adminPage}>
      <PageHeader
        title="Products & Inventory"
        subtitle={`${products.length} materials across ${outlets.map((o) => o.shortName).join(', ')}.`}
        actions={
          <>
            <StockLink />
            <Button variant="secondary" icon={Download} onClick={handleExportCatalog} className="max-sm:px-2.5">
              <span className="max-sm:hidden">Export CSV</span>
            </Button>
            <Button variant="secondary" icon={FileSpreadsheet} onClick={() => setIsImportOpen(true)} className="max-sm:px-2.5">
              <span className="max-sm:hidden">Import CSV</span>
            </Button>
            <Button variant="primary" icon={Plus} onClick={() => setIsNew(true)}>
              Add New Product
            </Button>
          </>
        }
      />

      {/* Catalog Value & Stats Header */}
      <div className="mb-4 grid grid-cols-2 gap-3 sm:grid-cols-4">
        <div className="tile rounded-2xl p-4">
          <div className="text-xs font-semibold text-slate-500">Catalog Size</div>
          <div className="mt-1 text-xl font-bold text-slate-900">{products.length} items</div>
        </div>
        <div className="tile rounded-2xl p-4">
          <div className="text-xs font-semibold text-slate-500">Estimated Retail Value</div>
          <div className="mt-1 truncate text-xl font-bold text-slate-900" title={lkr(totalCatalogValue)}>
            {lkrCompact(totalCatalogValue)}
          </div>
        </div>
        {(store === 'all' ? retail : outlets).slice(0, 2).map((o) => (
          <div key={o.id} className="tile min-w-0 rounded-2xl p-4">
            <div className="truncate text-xs font-semibold text-slate-500">{o.shortName}</div>
            <div className="mt-1 text-xl font-bold text-brand-700">
              {Math.round(products.reduce((s, p) => s + (p.stock[o.id] ?? 0), 0)).toLocaleString()} units
            </div>
          </div>
        ))}
      </div>

      <Panel padded={false}>
        {/* Search, Categories & Low Stock Filter */}
        <div className="space-y-3 p-4 border-b border-brand-100/70">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="relative w-full sm:max-w-sm">
              <Search className="pointer-events-none absolute top-1/2 left-3.5 size-4 -translate-y-1/2 text-brand-400" />
              <input
                value={q}
                onChange={(e) => setQ(e.target.value)}
                placeholder="Find by name, SKU, material, or colour..."
                className="field pl-10"
              />
            </div>

            <div className="flex items-center gap-2">
              <button
                onClick={() => setLowOnly((l) => !l)}
                className={cx(
                  'flex items-center gap-1.5 rounded-xl px-3 py-1.5 text-xs font-bold transition-all',
                  lowOnly
                    ? 'bg-amber-500 text-white shadow-sm'
                    : 'bg-white text-slate-700 ring-1 ring-brand-100 hover:bg-brand-50'
                )}
              >
                <span>At or below reorder level</span>
              </button>
            </div>
          </div>

          {/* Category Filter Pills */}
          <div className="no-scrollbar flex gap-1.5 overflow-x-auto pb-1 text-xs">
            {['All', ...CATEGORIES].map((c) => (
              <button
                key={c}
                onClick={() => setCategory(c)}
                className={cx(
                  'shrink-0 rounded-xl px-3 py-1.5 font-semibold whitespace-nowrap transition-colors',
                  category === c
                    ? 'bg-brand-600 text-white shadow-sm'
                    : 'bg-white text-slate-700 ring-1 ring-brand-100 hover:bg-brand-50'
                )}
              >
                {c}
              </button>
            ))}
          </div>
        </div>

        {/* Product Table */}
        <div className="overflow-x-auto">
          <table className="w-full min-w-[980px] text-left text-xs">
            <thead className="bg-slate-50/70 text-[11px] font-bold uppercase tracking-wider text-slate-500 border-b border-brand-100/60">
              <tr>
                <th className="py-3 pl-4 pr-3">Material</th>
                <th className="px-3 py-3">Category</th>
                <th className="px-3 py-3">Pricing Unit</th>
                <th className="px-3 py-3 text-right">Selling Price</th>
                <th className="px-3 py-3 text-right">Cost Price</th>
                {outlets.map((o) => (
                  <th key={o.id} className="px-3 py-3 text-center">
                    {o.shortName}
                  </th>
                ))}
                <th className="py-3 pr-4 pl-3 text-right">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-brand-100/60">
              {filtered.map((p) => {
                return (
                  <tr key={p.id} className="hover:bg-white/60 transition-colors">
                    <td className="min-w-[260px] py-3 pr-3 pl-4">
                      <div className="flex items-center gap-3">
                        <span className="flex size-10 shrink-0 items-center justify-center overflow-hidden rounded-xl bg-amber-50 text-xl ring-1 ring-black/5">
                          <ProductImage src={p.imageUrl} />
                        </span>
                        <div className="min-w-0">
                          <div className="font-bold text-slate-900 line-clamp-1">{p.name}</div>
                          <div className="text-[11px] text-slate-500">
                            {p.brand} {p.colour ? `· ${p.colour}` : ''} {p.materialType ? `· ${p.materialType}` : ''}
                          </div>
                        </div>
                      </div>
                    </td>

                    <td className="px-3 py-3 whitespace-nowrap">
                      <Badge tone="brand">{p.category}</Badge>
                    </td>

                    <td className="px-3 py-3 whitespace-nowrap">
                      <span className="font-bold capitalize text-slate-700">{p.baseUnit}</span>
                      {p.isLengthBased && (
                        <span className="block text-[10px] text-brand-600 font-medium">Cut-to-size</span>
                      )}
                    </td>

                    <td className="px-3 py-3 text-right font-bold text-slate-900 whitespace-nowrap">
                      {lkr(p.price)}
                    </td>

                    <td className="px-3 py-3 text-right text-slate-500 whitespace-nowrap">
                      {lkr(p.costPrice)}
                    </td>

                    {outlets.map((o) => {
                      const qty = p.stock[o.id] ?? 0;
                      return (
                        <td key={o.id} className="px-3 py-3 text-center whitespace-nowrap">
                          <span
                            className={cx(
                              'rounded-md px-2 py-0.5',
                              o.isWarehouse
                                ? 'font-medium text-slate-600'
                                : qty <= reorderLevelOf(p, settings)
                                ? 'bg-rose-50 font-bold text-rose-700 ring-1 ring-rose-200'
                                : 'font-bold text-slate-800'
                            )}
                          >
                            {qty}
                          </span>
                        </td>
                      );
                    })}

                    <td className="py-3 pr-4 pl-3 text-right whitespace-nowrap">
                      <div className="flex items-center justify-end gap-1">
                        <button
                          onClick={() => setStockProduct(p)}
                          className="rounded-lg bg-brand-50 px-2 py-1 text-xs font-bold text-brand-700 ring-1 ring-brand-200 hover:bg-brand-100"
                          title="Manage Stock & Transfers"
                        >
                          Stock
                        </button>
                        <button
                          onClick={() => setEditing(p)}
                          className="rounded-lg p-1 text-slate-500 hover:bg-slate-100 hover:text-slate-800"
                          title="Edit Product"
                          aria-label={`Edit ${p.name}`}
                        >
                          <Pencil className="size-4" />
                        </button>
                      </div>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>

          {filtered.length === 0 && (
            <div className="p-12 text-center text-slate-400">
              <EmptyState
                icon={Boxes}
                title="No materials found"
                text="Try adjusting your filter or search terms."
              />
            </div>
          )}
        </div>
      </Panel>

      {/* Add / Edit Modal */}
      {(isNew || editing) && (
        <ProductForm
          product={editing}
          onClose={() => {
            setIsNew(false);
            setEditing(null);
          }}
        />
      )}

      {/* Bulk CSV Import Modal */}
      <CsvImportModal
        open={isImportOpen}
        onClose={() => setIsImportOpen(false)}
        existingProducts={products}
        onImport={(imported) => {
          bulkUpsertProducts(imported);
          toast(`Successfully imported ${imported.length} products to catalog`);
        }}
      />

      {/* Stock Adjustment & Transfer Modal */}
      {stockProduct && (
        <StockModal product={stockProduct} onClose={() => setStockProduct(null)} />
      )}
    </div>
  );
};
