import React, { memo, useCallback, useDeferredValue, useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowLeftRight,
  Calculator,
  Check,
  Clock,
  Layers,
  Minus,
  PackageSearch,
  Pencil,
  Percent,
  Plus,
  Ruler,
  Save,
  ScanBarcode,
  Search,
  ShoppingBag,
  Sparkles,
  Tag,
  Trash2,
  UserPlus,
  X,
} from 'lucide-react';
import type { CartLine, Category, Customer, MeasurementUnit, Order, Product } from '../../types/pos';
import { CATEGORIES } from '../../types/pos';
import { useActions, useStore, useTill } from '../../context/StoreContext';
import { useAuth } from '../../context/AuthContext';
import { useHideTotals } from '../../context/useHideTotals';
import { reorderLevelOf } from '../../lib/purchasing';
import { initials, lkr, num } from '../../lib/format';
import { getEffectiveUnitPrice, lineKey, lineNet } from '../../lib/totals';
import {
  convertToBaseUnit,
  getAvailableUnitsFor,
  isPackUnit,
  isPieceUnit,
  unitLabel,
  unitShort,
} from '../../lib/conversions';
import { Avatar, Badge, Button, cx, EmptyState, Field, IconButton, Modal, ProductImage, useToast } from '../../components/ui';
import { ReceiptModal } from '../../components/Receipt';
import { useCart, useCartDispatch } from './cart';
import { shouldOpenDrawer } from '../../lib/printer';
import { PaymentModal } from './PaymentModal';
import { CustomerPicker } from './CustomerPicker';

/* ---------- Product Tile ---------- */

const ProductTile = memo(function ProductTile({
  product,
  stock,
  inCart,
  lowLevel,
  onAdd,
  elsewhere,
}: {
  product: Product;
  stock: number;
  /** Stock at the other shop and the warehouse, as "Label|qty" pairs joined by ";" (a string keeps the tile memoised). */
  elsewhere: string;
  inCart: number;
  lowLevel: number;
  onAdd: (p: Product) => void;
}) {
  const out = stock <= 0;
  const isPackItem = isPackUnit(product.baseUnit) || (product.packQuantity && product.packQuantity > 1);

  return (
    <button
      onClick={() => onAdd(product)}
      disabled={out}
      className={cx(
        'tile group relative flex flex-col rounded-2xl p-3 text-left transition-[transform,box-shadow] duration-150',
        out ? 'opacity-50' : 'hover:-translate-y-0.5 hover:shadow-lg hover:shadow-brand-900/10 active:translate-y-0 active:scale-[0.98]'
      )}
    >
      <div className="relative flex aspect-[4/3] items-center justify-center overflow-hidden rounded-xl bg-gradient-to-br from-amber-50 via-white to-orange-50 text-[38px] ring-1 ring-brand-100/60">
        <ProductImage
          src={product.imageUrl}
          alt={product.name}
          className="transition-transform duration-300 group-hover:scale-105"
        />
        {product.isLengthBased ? (
          <span className="absolute bottom-1 right-1 flex items-center gap-0.5 rounded-md bg-white/90 px-1.5 py-0.5 text-[10px] font-bold text-brand-700 shadow-sm ring-1 ring-black/5">
            <Ruler className="size-2.5" />
            Cut-to-size
          </span>
        ) : isPackItem ? (
          <span className="absolute bottom-1 right-1 flex items-center gap-0.5 rounded-md bg-amber-50/95 px-1.5 py-0.5 text-[10px] font-bold text-amber-800 shadow-sm ring-1 ring-amber-300">
            <Layers className="size-2.5" />
            Pkt / Pcs ({product.packQuantity || 10})
          </span>
        ) : null}
      </div>

      {inCart > 0 && (
        <span className="animate-pop absolute top-2 right-2 flex h-6 min-w-6 items-center justify-center rounded-full bg-brand-600 px-1.5 text-xs font-bold text-white shadow-md shadow-brand-600/40">
          {inCart}
        </span>
      )}

      <div className="mt-2.5 truncate text-[11px] font-semibold tracking-wide text-brand-600 uppercase">
        {product.brand}
      </div>
      <div className="line-clamp-2 min-h-[2.5em] text-[13px] leading-tight font-semibold text-slate-800">
        {product.name}
      </div>

      <div className="mt-auto pt-2">
        {product.colour && <div className="truncate text-[11px] text-slate-400">{product.colour}</div>}
        <div className="flex flex-wrap items-end justify-between gap-x-2 gap-y-1">
          <div className="text-sm font-bold whitespace-nowrap text-slate-900">
            {lkr(product.price)}
            <span className="text-[11px] font-normal text-slate-500">/{unitShort(product.baseUnit)}</span>
          </div>
          {out ? (
            <Badge tone="bad">Out of stock</Badge>
          ) : stock <= lowLevel ? (
            <Badge tone="warn">
              {num(stock)} {unitShort(product.baseUnit)} left
            </Badge>
          ) : (
            <span className="text-[11px] font-medium whitespace-nowrap text-slate-400">
              {num(stock)} {unitShort(product.baseUnit)}
            </span>
          )}
        </div>
        <div className="mt-1.5 space-y-0.5 border-t border-brand-100/60 pt-1.5 text-[10px] font-medium text-slate-500">
          {elsewhere.split(';').map((pair) => {
            const [label, qty] = pair.split('|');
            return (
              <div key={label} className="flex justify-between gap-2">
                <span className="truncate">{label}</span>
                <span className="shrink-0 tabular-nums">
                  {qty} {unitShort(product.baseUnit)}
                </span>
              </div>
            );
          })}
        </div>
      </div>
    </button>
  );
});

/* ---------- Measurement, Cut & Packet/Piece Selector Modal ---------- */

interface CutModalProps {
  product: Product | null;
  editing?: CartLine | null;
  onConfirm: (p: Product, unit: string, qty: number, inches: number, customPrice?: number) => void;
  onClose: () => void;
}

const CutSelectorModal: React.FC<CutModalProps> = ({ product, editing, onConfirm, onClose }) => {
  const { settings } = useStore();
  const [unit, setUnit] = useState<string>('meter');
  const [qty, setQty] = useState<string>('1');
  const [inches, setInches] = useState<string>('0');
  const [overridePrice, setOverridePrice] = useState<string>('');
  const [isCustomPrice, setIsCustomPrice] = useState(false);

  useEffect(() => {
    if (product) {
      setUnit(editing?.soldUnit ?? (product.baseUnit || 'meter'));
      setQty(String(editing?.inputQty ?? 1));
      setInches(String(editing?.inputInches ?? 0));
      setOverridePrice(String(editing?.customPrice ?? product.price));
      setIsCustomPrice(!!editing && editing.customPrice !== undefined);
    }
  }, [product, editing]);

  if (!product) return null;

  const numQty = Math.max(0, parseFloat(qty) || 0);
  const numInches = Math.max(0, parseFloat(inches) || 0);
  const activePrice = isCustomPrice && parseFloat(overridePrice) >= 0 ? parseFloat(overridePrice) : product.price;

  // Real-time calculation using conversion engine (with packQuantity support)
  const { baseQty, displayQtyString } = convertToBaseUnit(
    numQty,
    unit,
    numInches,
    product.baseUnit,
    settings.conversions,
    product.packQuantity
  );

  const calculatedTotal = Math.round(baseQty * activePrice * 100) / 100;

  const handleUnitChange = (newUnit: string) => {
    setUnit(newUnit);
    if (newUnit === 'feet_inches' && numInches === 0) {
      setInches('4');
    }
  };

  const handleApplyPreset = (presetQty: number, presetUnit?: string, presetInches?: number) => {
    if (presetUnit) setUnit(presetUnit);
    setQty(String(presetQty));
    if (presetInches !== undefined) setInches(String(presetInches));
  };

  const availableUnits = getAvailableUnitsFor(product.baseUnit, product.isLengthBased);
  const isPackOrPiece = isPackUnit(product.baseUnit) || isPieceUnit(product.baseUnit) || (product.packQuantity && product.packQuantity > 1);
  const perPack = product.packQuantity || (product.baseUnit === 'dozen' ? 12 : 10);
  const piecePrice = Math.round((activePrice / perPack) * 100) / 100;

  return (
    <Modal
      open={!!product}
      onClose={onClose}
      title={
        editing
          ? 'Edit Cut / Quantity'
          : product.isLengthBased
          ? 'Measurement & Cut Quantity'
          : isPackOrPiece
          ? 'Packet & Pieces Quantity'
          : 'Choose Quantity'
      }
      icon={product.isLengthBased ? Ruler : Layers}
      width="max-w-lg"
      footer={
        <>
          <Button variant="ghost" onClick={onClose}>
            Cancel
          </Button>
          <Button
            variant="primary"
            size="lg"
            onClick={() => onConfirm(product, unit, numQty, numInches, isCustomPrice ? activePrice : undefined)}
            disabled={numQty <= 0 && numInches <= 0}
            className="min-w-44 flex-1 sm:flex-none"
          >
            {editing ? 'Update' : 'Add'} {lkr(calculatedTotal)}
          </Button>
        </>
      }
    >
      <div className="space-y-4">
        {/* Product summary header */}
        <div className="tile flex items-center gap-3.5 rounded-2xl p-3 bg-brand-50/50">
          <div className="flex size-14 shrink-0 items-center justify-center overflow-hidden rounded-2xl bg-white text-3xl shadow-sm ring-1 ring-brand-100">
            <ProductImage src={product.imageUrl} alt={product.name} />
          </div>
          <div className="min-w-0 flex-1">
            <div className="flex min-w-0 items-center gap-2">
              <span className="truncate text-sm font-bold text-slate-900">{product.name}</span>
              <Badge tone="brand" className="max-sm:hidden">{product.category}</Badge>
            </div>
            <div className="truncate text-xs text-slate-500">
              {product.brand} · Base price: <strong className="text-slate-800">{lkr(product.price)} / {product.baseUnit}</strong>
              {isPackOrPiece && (
                <span className="ml-1 text-amber-700 font-semibold">
                  ({lkr(piecePrice)} / pc)
                </span>
              )}
            </div>
          </div>
        </div>

        {/* Unit Selector: for Length materials or Discrete Packet/Pieces */}
        {product.isLengthBased ? (
          <div>
            <label className="mb-1.5 block text-xs font-semibold text-slate-600">
              Customer Requested Unit:
            </label>
            <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
              {[
                { id: 'meter', label: 'Meters (m)' },
                { id: 'foot', label: 'Feet (ft)' },
                { id: 'yard', label: 'Yards (yd)' },
                { id: 'feet_inches', label: 'Feet + Inches' },
              ].map((u) => (
                <button
                  key={u.id}
                  type="button"
                  onClick={() => handleUnitChange(u.id)}
                  className={cx(
                    'h-11 rounded-xl text-xs font-bold transition-all',
                    unit === u.id
                      ? 'bg-brand-600 text-white shadow-md shadow-brand-600/30'
                      : 'bg-white text-slate-700 ring-1 ring-brand-100 hover:bg-brand-50'
                  )}
                >
                  {u.label}
                </button>
              ))}
            </div>
          </div>
        ) : isPackOrPiece ? (
          <div>
            <div className="mb-1.5 flex items-center justify-between">
              <label className="text-xs font-semibold text-slate-600">
                Billing Unit (Break Packet or Sell Pieces):
              </label>
              <span className="rounded-md bg-amber-50 px-2 py-0.5 text-[11px] font-bold text-amber-800 ring-1 ring-amber-200">
                1 pkt = {perPack} pcs
              </span>
            </div>
            <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
              {availableUnits.map((u) => (
                <button
                  key={u.id}
                  type="button"
                  onClick={() => handleUnitChange(u.id)}
                  className={cx(
                    'h-11 rounded-xl text-xs font-bold transition-all',
                    unit === u.id
                      ? 'bg-brand-600 text-white shadow-md shadow-brand-600/30'
                      : 'bg-white text-slate-700 ring-1 ring-brand-100 hover:bg-brand-50'
                  )}
                >
                  {u.label}
                </button>
              ))}
            </div>
          </div>
        ) : (
          <div className="flex items-center gap-2 text-xs text-slate-500">
            <span>Product Unit: <strong>{unitLabel(product.baseUnit)}</strong></span>
          </div>
        )}

        {/* Quantity Inputs */}
        <div className="grid gap-3 sm:grid-cols-2">
          {unit === 'feet_inches' ? (
            <>
              <Field label="Feet">
                <input
                  type="number"
                  step="any"
                  value={qty}
                  onChange={(e) => setQty(e.target.value)}
                  className="field h-12 text-lg font-bold"
                  placeholder="e.g. 4"
                  autoFocus
                />
              </Field>
              <Field label="Inches">
                <input
                  type="number"
                  step="any"
                  value={inches}
                  onChange={(e) => setInches(e.target.value)}
                  className="field h-12 text-lg font-bold"
                  placeholder="e.g. 4"
                />
              </Field>
            </>
          ) : (
            <Field label={`Quantity in ${unitLabel(unit)}`} className="sm:col-span-2">
              <input
                type="number"
                step="any"
                value={qty}
                onChange={(e) => setQty(e.target.value)}
                className="field h-12 text-lg font-bold"
                placeholder={isPieceUnit(unit) ? 'e.g. 2' : 'e.g. 1'}
                autoFocus
              />
            </Field>
          )}
        </div>

        {/* Quick Presets for fast counter billing */}
        <div>
          <div className="mb-1 text-[11px] font-semibold text-slate-400 uppercase">Quick Presets:</div>
          <div className="flex flex-wrap gap-1.5">
            {product.isLengthBased ? (
              <>
                {unit === 'meter' &&
                  [1, 1.5, 2, 2.5, 3, 5, 8, 10].map((val) => (
                    <button
                      key={val}
                      type="button"
                      onClick={() => setQty(String(val))}
                      className="rounded-lg bg-white px-2.5 py-1 text-xs font-semibold text-slate-700 ring-1 ring-brand-100 hover:bg-brand-50"
                    >
                      {val} m
                    </button>
                  ))}
                {unit === 'foot' &&
                  [2, 3, 4, 5, 6, 8, 10, 12, 15].map((val) => (
                    <button
                      key={val}
                      type="button"
                      onClick={() => setQty(String(val))}
                      className="rounded-lg bg-white px-2.5 py-1 text-xs font-semibold text-slate-700 ring-1 ring-brand-100 hover:bg-brand-50"
                    >
                      {val} ft
                    </button>
                  ))}
                {unit === 'yard' &&
                  [1, 2, 3, 4, 5, 6, 8, 10].map((val) => (
                    <button
                      key={val}
                      type="button"
                      onClick={() => setQty(String(val))}
                      className="rounded-lg bg-white px-2.5 py-1 text-xs font-semibold text-slate-700 ring-1 ring-brand-100 hover:bg-brand-50"
                    >
                      {val} yd
                    </button>
                  ))}
                {unit === 'feet_inches' &&
                  [
                    { f: 4, i: 4, label: '4 ft 4 in' },
                    { f: 3, i: 6, label: '3 ft 6 in' },
                    { f: 5, i: 8, label: '5 ft 8 in' },
                    { f: 6, i: 3, label: '6 ft 3 in' },
                    { f: 8, i: 6, label: '8 ft 6 in' },
                  ].map((p, idx) => (
                    <button
                      key={idx}
                      type="button"
                      onClick={() => handleApplyPreset(p.f, 'feet_inches', p.i)}
                      className="rounded-lg bg-white px-2.5 py-1 text-xs font-semibold text-slate-700 ring-1 ring-brand-100 hover:bg-brand-50"
                    >
                      {p.label}
                    </button>
                  ))}
              </>
            ) : isPieceUnit(unit) ? (
              [1, 2, 3, 4, 5, 6, 8, 10, 12, 20, 50].map((val) => (
                <button
                  key={val}
                  type="button"
                  onClick={() => setQty(String(val))}
                  className="rounded-lg bg-white px-2.5 py-1 text-xs font-semibold text-slate-700 ring-1 ring-brand-100 hover:bg-brand-50"
                >
                  {val} {val === 1 ? 'pc' : 'pcs'}
                </button>
              ))
            ) : (
              [1, 2, 3, 4, 5, 10].map((val) => (
                <button
                  key={val}
                  type="button"
                  onClick={() => setQty(String(val))}
                  className="rounded-lg bg-white px-2.5 py-1 text-xs font-semibold text-slate-700 ring-1 ring-brand-100 hover:bg-brand-50"
                >
                  {val} {unitShort(unit)}
                </button>
              ))
            )}
          </div>
        </div>

        {/* Real-time Calculation Summary Card */}
        <div className="rounded-2xl bg-gradient-to-br from-brand-500/10 via-orange-500/5 to-amber-500/10 p-3.5 ring-1 ring-brand-200">
          <div className="flex items-center justify-between gap-3 text-xs text-slate-600">
            <span className="font-medium">Customer Requested:</span>
            <strong className="text-slate-900 font-bold">{displayQtyString}</strong>
          </div>
          <div className="mt-1 flex items-center justify-between gap-3 text-xs text-slate-600">
            <span className="shrink-0 font-medium">Base Conversion:</span>
            <strong className="text-right font-bold text-brand-700">
              = {baseQty} {unitLabel(product.baseUnit)} @ {lkr(activePrice)}/{unitShort(product.baseUnit)}
              {isPieceUnit(unit) && isPackUnit(product.baseUnit) && (
                <span className="block text-[11px] font-normal text-slate-500">
                  Rate: {lkr(piecePrice)} per piece
                </span>
              )}
            </strong>
          </div>
          <div className="mt-2.5 flex items-baseline justify-between border-t border-brand-200/60 pt-2">
            <span className="text-sm font-bold text-slate-900">Total Price:</span>
            <span className="text-xl font-bold tracking-tight text-slate-900">{lkr(calculatedTotal)}</span>
          </div>
        </div>

        {/* Manual Price Override Option */}
        <div className="pt-1">
          <div className="flex items-center justify-between">
            <label className="flex items-center gap-2 cursor-pointer text-xs font-semibold text-slate-600">
              <input
                type="checkbox"
                checked={isCustomPrice}
                onChange={(e) => setIsCustomPrice(e.target.checked)}
                className="rounded border-slate-300 text-brand-600 focus:ring-brand-500"
              />
              <span>Manually override rate (negotiated price)</span>
            </label>
          </div>
          {isCustomPrice && (
            <div className="mt-2 animate-fade">
              <input
                type="number"
                step="any"
                value={overridePrice}
                onChange={(e) => setOverridePrice(e.target.value)}
                placeholder={`Standard: ${product.price}`}
                className="field"
              />
            </div>
          )}
        </div>
      </div>
    </Modal>
  );
};

/* ---------- Quick Custom Product Modal (On-The-Fly) ---------- */

interface QuickItemModalProps {
  open: boolean;
  onClose: () => void;
  onAdd: (product: Product, qty: number, saveToCatalog: boolean) => void;
}

const QuickItemModal: React.FC<QuickItemModalProps> = ({ open, onClose, onAdd }) => {
  const [name, setName] = useState('');
  const [brand, setBrand] = useState('Deen Special');
  const [category, setCategory] = useState<Category>('Upholstery & Sofa');
  const [unit, setUnit] = useState<MeasurementUnit>('meter');
  const [price, setPrice] = useState('');
  const [costPrice, setCostPrice] = useState('');
  const [qty, setQty] = useState('1');
  const [saveToCatalog, setSaveToCatalog] = useState(false);
  const hideCost = useHideTotals();

  if (!open) return null;

  const numPrice = parseFloat(price) || 0;
  const numQty = parseFloat(qty) || 1;
  const numCost = parseFloat(costPrice) || Math.round(numPrice * 0.7);

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!name.trim() || numPrice <= 0) return;

    const isLength = ['meter', 'foot', 'yard', 'sq.ft'].includes(unit);
    const customProduct: Product = {
      id: `prd-custom-${Date.now().toString(36)}`,
      name: name.trim(),
      brand: brand.trim() || 'Deen Special',
      barcode: `CUST-${Date.now().toString().slice(-6)}`,
      category,
      baseUnit: unit,
      isLengthBased: isLength,
      price: numPrice,
      costPrice: numCost,
      taxRate: 0,
      stock: {},
      image: isLength ? '' : '',
      description: 'Quick uncataloged item punched at till',
    };

    onAdd(customProduct, numQty, saveToCatalog);
    setName('');
    setPrice('');
    setCostPrice('');
    setQty('1');
    setSaveToCatalog(false);
    onClose();
  };

  return (
    <Modal
      open={open}
      onClose={onClose}
      title="Quick Custom / Uncataloged Item"
      subtitle="Punch a custom material, offcut or service directly to this bill"
      icon={Sparkles}
      width="max-w-md"
      footer={
        <>
          <Button variant="ghost" onClick={onClose}>
            Cancel
          </Button>
          <Button
            type="submit"
            form="quick-item-form"
            variant="primary"
            disabled={!name.trim() || numPrice <= 0}
            className="min-w-36"
          >
            Add to Bill ({lkr(numPrice * numQty)})
          </Button>
        </>
      }
    >
      <form id="quick-item-form" onSubmit={handleSubmit} className="space-y-3">
        <Field label="Item Name / Description">
          <input
            value={name}
            onChange={(e) => setName(e.target.value)}
            className="field"
            placeholder="e.g. Special Black Rexine Offcut, Heavy Brass Rivets"
            autoFocus
            required
          />
        </Field>

        <div className="grid grid-cols-2 gap-2">
          <Field label="Category">
            <select
              value={category}
              onChange={(e) => setCategory(e.target.value as Category)}
              className="field text-xs"
            >
              {CATEGORIES.map((c) => (
                <option key={c} value={c}>
                  {c}
                </option>
              ))}
            </select>
          </Field>
          <Field label="Unit">
            <select
              value={unit}
              onChange={(e) => setUnit(e.target.value as MeasurementUnit)}
              className="field text-xs"
            >
              <option value="meter">Meter (m)</option>
              <option value="yard">Yard (yd)</option>
              <option value="foot">Foot (ft)</option>
              <option value="pcs">Pieces (pcs)</option>
              <option value="pkt">Packet (pkt)</option>
              <option value="roll">Roll</option>
              <option value="sheet">Sheet</option>
              <option value="can">Can / Tin</option>
              <option value="noz">Numbers (nos)</option>
            </select>
          </Field>
        </div>

        <div className="grid grid-cols-3 gap-2">
          <Field label="Unit Price (LKR)">
            <input
              type="number"
              step="any"
              value={price}
              onChange={(e) => setPrice(e.target.value)}
              className="field font-bold"
              placeholder="e.g. 1500"
              required
            />
          </Field>
          <Field label="Qty">
            <input
              type="number"
              step="any"
              value={qty}
              onChange={(e) => setQty(e.target.value)}
              className="field font-bold"
              placeholder="1"
            />
          </Field>
          {!hideCost && <Field label="Est. Cost (LKR)">
            <input
              type="number"
              step="any"
              value={costPrice}
              onChange={(e) => setCostPrice(e.target.value)}
              className="field"
              placeholder="Optional"
            />
          </Field>}
        </div>

        <div className="rounded-xl bg-slate-50 p-2.5 ring-1 ring-slate-200">
          <label className="flex items-center gap-2 text-xs font-semibold text-slate-700 cursor-pointer">
            <input
              type="checkbox"
              checked={saveToCatalog}
              onChange={(e) => setSaveToCatalog(e.target.checked)}
              className="rounded border-slate-300 text-brand-600 focus:ring-brand-500"
            />
            <span>Save permanently to product catalog for future sales</span>
          </label>
        </div>
      </form>
    </Modal>
  );
};

/* ---------- Cart Row (Simple, Uncongested Bill Line) ---------- */

const CartRow = memo(function CartRow({
  line,
  maxDiscount,
  stock,
  onEditCut,
}: {
  line: CartLine;
  maxDiscount: number;
  stock: number;
  onEditCut: (line: CartLine) => void;
}) {
  const dispatch = useCartDispatch();
  const [editingDiscount, setEditingDiscount] = useState(false);
  const [customCashDiscount, setCustomCashDiscount] = useState('');
  const short = line.qty > stock;
  const steps = [0, 5, 10, 15, 20, 25, 30].filter((d) => d <= maxDiscount);
  const key = lineKey(line);

  const handleApplyCashDiscount = () => {
    const amt = parseFloat(customCashDiscount) || 0;
    if (amt > 0) {
      dispatch({ type: 'lineDiscountAmount', key, amount: amt });
    } else {
      dispatch({ type: 'discount', key, percent: 0 });
    }
    setCustomCashDiscount('');
    setEditingDiscount(false);
  };

  return (
    <div className="tile animate-rise rounded-2xl p-3 transition-shadow hover:shadow-sm">
      <div className="flex items-start gap-3">
        <div className="flex size-11 shrink-0 items-center justify-center overflow-hidden rounded-xl bg-gradient-to-br from-amber-50 to-orange-50 text-2xl ring-1 ring-black/5">
          <ProductImage src={line.imageUrl} />
        </div>

        <div className="min-w-0 flex-1">
          <div className="flex items-center gap-1.5">
            <span className="line-clamp-1 text-sm font-bold text-slate-900">{line.name}</span>
          </div>
          <div className="flex items-center gap-2 text-xs text-slate-500">
            <span>{line.brand}</span>
            {line.colour && <span>· {line.colour}</span>}
          </div>

          {/* Clean Measurement Badge */}
          <div className="mt-1 flex flex-wrap items-center gap-1.5">
            <button
              onClick={() => onEditCut(line)}
              className="inline-flex items-center gap-1 rounded-lg bg-brand-50 px-2 py-0.5 text-xs font-bold text-brand-700 ring-1 ring-brand-200/80 hover:bg-brand-100 transition-colors"
              title="Click to edit measurement or break packet into pieces"
            >
              {line.baseUnit === 'meter' || line.baseUnit === 'yard' || line.baseUnit === 'foot' ? (
                <Ruler className="size-3" />
              ) : (
                <Layers className="size-3" />
              )}
              <span>{line.displayQtyString}</span>
              <Pencil className="size-2.5 opacity-60" />
            </button>

            {line.soldUnit !== line.baseUnit && (
              <span className="text-[11px] text-slate-400">
                ({line.qty} {unitShort(line.baseUnit)} @ {lkr(getEffectiveUnitPrice(line))})
              </span>
            )}
          </div>
          {short && (
            <div className="mt-1 text-[11px] font-semibold text-amber-700">
              Only {num(stock)} {unitShort(line.baseUnit)} in stock at this store
            </div>
          )}
        </div>

        <div className="shrink-0 text-right">
          <div className="text-sm font-bold whitespace-nowrap text-slate-900">
            {lkr(lineNet(line))}
          </div>
          {line.discountPercent > 0 && (
            <div className="text-[11px] font-semibold text-emerald-600">
              −{line.discountPercent}% off
            </div>
          )}
          {line.discountAmount && line.discountAmount > 0 && (
            <div className="text-[11px] font-semibold text-emerald-600">
              −{lkr(line.discountAmount)} off
            </div>
          )}
        </div>
      </div>

      {/* Row Steppers and Actions */}
      <div className="mt-2.5 flex items-center justify-between border-t border-brand-100/50 pt-2">
        <div className="flex items-center rounded-xl bg-white/90 p-0.5 ring-1 ring-brand-100">
          <button
            onClick={() => dispatch({ type: 'qty', key, qty: Math.max(0, line.inputQty - 1) })}
            className="flex size-7 items-center justify-center rounded-lg text-slate-600 hover:bg-brand-50 hover:text-brand-700"
            aria-label="Decrease quantity"
          >
            <Minus className="size-3" />
          </button>
          <span className="w-14 text-center text-xs font-bold text-slate-900 tabular-nums">
            {line.inputQty} {unitShort(line.soldUnit)}
          </span>
          <button
            onClick={() => dispatch({ type: 'qty', key, qty: line.inputQty + 1 })}
            className="flex size-7 items-center justify-center rounded-lg text-slate-600 hover:bg-brand-50 hover:text-brand-700"
            aria-label="Increase quantity"
          >
            <Plus className="size-3" />
          </button>
        </div>

        <div className="flex items-center gap-1">
          <button
            onClick={() => setEditingDiscount((e) => !e)}
            className={cx(
              'flex h-7 items-center gap-1 rounded-lg px-2 text-xs font-semibold transition-colors',
              editingDiscount || line.discountPercent || (line.discountAmount && line.discountAmount > 0)
                ? 'bg-brand-50 text-brand-700 ring-1 ring-brand-200'
                : 'text-slate-500 hover:bg-white hover:text-brand-700'
            )}
          >
            <Percent className="size-3" />
            <span>Discount</span>
          </button>

          <IconButton
            icon={Trash2}
            label="Remove item"
            tone="danger"
            onClick={() => dispatch({ type: 'remove', key })}
          />
        </div>
      </div>

      {/* Discount selection drawer (Percentage + Cash Amount) */}
      {editingDiscount && (
        <div className="animate-fade mt-2 space-y-2 border-t border-brand-100/70 pt-2">
          <div className="flex flex-wrap gap-1">
            {steps.map((d) => (
              <button
                key={d}
                onClick={() => {
                  dispatch({ type: 'discount', key, percent: d });
                  setEditingDiscount(false);
                }}
                className={cx(
                  'h-6 rounded-md px-2 text-[11px] font-semibold transition-colors',
                  line.discountPercent === d && !line.discountAmount
                    ? 'bg-brand-600 text-white'
                    : 'bg-white text-slate-600 ring-1 ring-brand-100 hover:text-brand-700'
                )}
              >
                {d === 0 ? 'None' : `${d}%`}
              </button>
            ))}
          </div>

          <div className="flex items-center gap-1.5 pt-1">
            <input
              type="number"
              step="any"
              placeholder="Or Cash discount (LKR)"
              value={customCashDiscount}
              onChange={(e) => setCustomCashDiscount(e.target.value)}
              className="field h-7 text-xs flex-1"
            />
            <Button size="sm" variant="secondary" onClick={handleApplyCashDiscount}>
              Apply LKR
            </Button>
          </div>
        </div>
      )}
    </div>
  );
});

/* ---------- Cart Panel ---------- */

const CartPanel: React.FC<{
  onPay: () => void;
  onSavePending: () => void;
  onPickCustomer: () => void;
  customer?: Customer;
  onEditCut: (line: CartLine) => void;
}> = ({ onPay, onSavePending, onPickCustomer, customer, onEditCut }) => {
  const { lines, totals } = useCart();
  const dispatch = useCartDispatch();
  const { products, settings } = useStore();
  const { outlet } = useTill();

  const [showOverride, setShowOverride] = useState(false);
  const [customTotalInput, setCustomTotalInput] = useState('');
  const [cashDiscountInput, setCashDiscountInput] = useState('');

  const handleApplyOverrideTotal = () => {
    const target = parseFloat(customTotalInput);
    if (!isNaN(target) && target >= 0) {
      dispatch({ type: 'customTotal', total: target });
      setShowOverride(false);
      setCustomTotalInput('');
    }
  };

  const handleApplyCashDiscount = () => {
    const disc = parseFloat(cashDiscountInput);
    if (!isNaN(disc) && disc > 0) {
      dispatch({ type: 'cartDiscount', amount: disc });
      setShowOverride(false);
      setCashDiscountInput('');
    }
  };

  const handleResetDiscounts = () => {
    dispatch({ type: 'cartDiscount', amount: undefined });
    dispatch({ type: 'customTotal', total: undefined });
    setShowOverride(false);
  };

  return (
    <div className="flex h-full min-h-0 flex-col overflow-y-auto overscroll-contain">
      {/* Current sale header */}
      <div className="flex items-center justify-between px-4 pt-4 pb-3">
        <div>
          <h2 className="text-base font-bold text-slate-900">Current Bill</h2>
          <p className="text-xs text-slate-500">
            {totals.items === 0 ? 'No items added' : `${totals.items} item${totals.items === 1 ? '' : 's'}`} · {outlet.shortName}
          </p>
        </div>
        {lines.length > 0 && (
          <Button size="sm" variant="ghost" icon={X} onClick={() => dispatch({ type: 'clear' })}>
            Clear
          </Button>
        )}
      </div>

      {/* Customer selector */}
      <div className="px-4 pb-3">
        {customer ? (
          <div className="tile flex items-center gap-3 rounded-2xl p-2.5 bg-brand-50/40">
            <Avatar text={initials(customer.name)} />
            <button onClick={onPickCustomer} className="min-w-0 flex-1 text-left">
              <div className="truncate text-sm font-bold text-slate-800">{customer.name}</div>
              <div className="flex items-center gap-2 text-xs text-slate-500">
                {customer.companyName && <span>{customer.companyName}</span>}
                {customer.balance > 0 && (
                  <span className="font-semibold text-rose-600">Due: {lkr(customer.balance)}</span>
                )}
              </div>
            </button>
            <IconButton icon={X} label="Remove customer" onClick={() => dispatch({ type: 'customer', customerId: null })} />
          </div>
        ) : (
          <button
            onClick={onPickCustomer}
            className="flex w-full items-center gap-3 rounded-2xl border border-dashed border-brand-200 bg-white/40 p-2.5 text-left transition-colors hover:border-brand-400 hover:bg-white/70"
          >
            <div className="flex size-9 items-center justify-center rounded-full bg-brand-50 text-brand-600">
              <UserPlus className="size-4" />
            </div>
            <div>
              <div className="text-sm font-semibold text-slate-700">Add Customer / Workshop</div>
              <div className="text-xs text-slate-500">Assign to customer credit account or loyalty</div>
            </div>
          </button>
        )}
      </div>

      {/* Bill items list */}
      <div className="min-h-40 flex-1 space-y-2.5 overflow-y-auto overscroll-contain px-4 pb-2">
        {lines.map((l) => (
          <CartRow
            key={lineKey(l)}
            line={l}
            maxDiscount={settings.maxCashierDiscount}
            stock={
              (products.find((p) => p.id === l.productId)?.stock[outlet.id] ?? Infinity) -
              lines.filter((o) => o.productId === l.productId && o !== l).reduce((sum, o) => sum + o.qty, 0)
            }
            onEditCut={onEditCut}
          />
        ))}

        {lines.length === 0 && (
          <EmptyState
            icon={ShoppingBag}
            title="Bill is empty"
            text="Tap any material, carpet or hardware item to add it."
          />
        )}
      </div>

      {/* Clean Bill Totals & Actions */}
      <div className="shrink-0 space-y-1.5 border-t border-brand-100/70 bg-white/40 px-4 pt-3 pb-4 text-sm">
        <div className="flex justify-between text-slate-500">
          <span>Subtotal</span>
          <span className="font-medium text-slate-700 tabular-nums">{lkr(totals.subtotal)}</span>
        </div>

        {/* Total Price Override / Bargain Feature */}
        <div className="pt-0.5 pb-1">
          <button
            type="button"
            onClick={() => setShowOverride(!showOverride)}
            className="flex items-center gap-1 text-xs font-semibold text-brand-600 hover:text-brand-800 transition-colors"
          >
            <Tag className="size-3" />
            <span>
              {totals.isOverridden || totals.customDiscount
                ? 'Edit Bargain / Bill Discount'
                : '+ Negotiate Bill Total / Cash Discount'}
            </span>
          </button>

          {showOverride && (
            <div className="animate-fade mt-2 space-y-2 rounded-2xl bg-amber-50/70 p-3 ring-1 ring-amber-200">
              <div>
                <label className="text-[11px] font-bold text-amber-900 block mb-1">
                  Override Grand Total Directly (Bargain):
                </label>
                <div className="flex gap-1.5">
                  <input
                    type="number"
                    step="any"
                    placeholder={`e.g. ${Math.floor(totals.subtotal * 0.9 / 100) * 100}`}
                    value={customTotalInput}
                    onChange={(e) => setCustomTotalInput(e.target.value)}
                    className="field h-8 text-xs font-bold flex-1"
                  />
                  <Button size="sm" variant="primary" onClick={handleApplyOverrideTotal}>
                    Set Total
                  </Button>
                </div>
              </div>

              <div>
                <label className="text-[11px] font-bold text-amber-900 block mb-1">
                  Or Deduct Flat Cash Discount (LKR):
                </label>
                <div className="flex gap-1.5">
                  <input
                    type="number"
                    step="any"
                    placeholder="e.g. 250"
                    value={cashDiscountInput}
                    onChange={(e) => setCashDiscountInput(e.target.value)}
                    className="field h-8 text-xs font-bold flex-1"
                  />
                  <Button size="sm" variant="secondary" onClick={handleApplyCashDiscount}>
                    Deduct
                  </Button>
                </div>
              </div>

              {(totals.isOverridden || totals.customDiscount) && (
                <div className="pt-1 border-t border-amber-200/60">
                  <button
                    type="button"
                    onClick={handleResetDiscounts}
                    className="text-xs font-bold text-rose-600 hover:text-rose-800"
                  >
                    Reset to Standard Pricing
                  </button>
                </div>
              )}
            </div>
          )}
        </div>

        {totals.isOverridden && (
          <div className="rounded-xl bg-amber-100/70 p-2 text-xs font-semibold text-amber-900 ring-1 ring-amber-300">
            <div className="flex justify-between">
              <span>Negotiated Agreed Total:</span>
              <strong className="text-amber-950 font-bold">{lkr(totals.total)}</strong>
            </div>
            <div className="flex justify-between text-emerald-700 text-[11px] mt-0.5">
              <span>Discount Absorbed:</span>
              <span>−{lkr(totals.discount)}</span>
            </div>
          </div>
        )}

        {!totals.isOverridden && totals.discount > 0 && (
          <div className="flex justify-between text-emerald-700">
            <span>Discount</span>
            <span className="font-medium tabular-nums">−{lkr(totals.discount)}</span>
          </div>
        )}

        {totals.tax > 0 && (
          <div className="flex justify-between text-slate-500">
            <span>VAT</span>
            <span className="font-medium text-slate-700 tabular-nums">{lkr(totals.tax)}</span>
          </div>
        )}

        <div className="flex items-baseline justify-between pt-1.5">
          <span className="text-base font-bold text-slate-900">Total</span>
          <span className="text-2xl font-bold tracking-tight text-slate-900">{lkr(totals.total)}</span>
        </div>

        <div className="grid grid-cols-2 gap-2 pt-2">
          <Button
            variant="secondary"
            size="md"
            icon={Clock}
            disabled={lines.length === 0}
            onClick={onSavePending}
            title="Save as unpaid pending bill (e.g. for customer pickup or remote order)"
          >
            Save Unpaid
          </Button>

          <Button
            variant="primary"
            size="md"
            disabled={lines.length === 0}
            onClick={onPay}
            className="shadow-md shadow-brand-600/30 font-bold"
          >
            Charge {lkr(totals.total)}
          </Button>
        </div>
      </div>
    </div>
  );
};

/* ---------- Main Sell Component ---------- */

export const Sell: React.FC = () => {
  const { products, customers, settings, outlets } = useStore();
  const { outlet } = useTill();
  const otherOutlets = useMemo(() => outlets.filter((o) => o.id !== outlet.id), [outlets, outlet.id]);
  const { user } = useAuth();
  const { lines, customerId, totals } = useCart();
  const dispatch = useCartDispatch();
  const { checkout, quickAddProduct } = useActions();
  const toast = useToast();

  const [query, setQuery] = useState('');
  const [category, setCategory] = useState<string>('All');
  const [payOpen, setPayOpen] = useState(false);
  const [pickerOpen, setPickerOpen] = useState(false);
  const [billOpen, setBillOpen] = useState(false);
  const [quickItemOpen, setQuickItemOpen] = useState(false);
  const [receipt, setReceipt] = useState<Order | null>(null);
  const [printOnOpen, setPrintOnOpen] = useState(false);
  const [drawerOnOpen, setDrawerOnOpen] = useState(false);
  const [activeCutProduct, setActiveCutProduct] = useState<Product | null>(null);
  const [editingLine, setEditingLine] = useState<CartLine | null>(null);
  const searchRef = useRef<HTMLInputElement>(null);
  const deferredQuery = useDeferredValue(query);

  const customer = customers.find((c) => c.id === customerId);

  const filtered = useMemo(() => {
    const q = deferredQuery.trim().toLowerCase();
    return products.filter(
      (p) =>
        (category === 'All' || p.category === category) &&
        (!q ||
          p.name.toLowerCase().includes(q) ||
          p.brand.toLowerCase().includes(q) ||
          p.barcode.includes(q) ||
          p.materialType?.toLowerCase().includes(q) ||
          p.colour?.toLowerCase().includes(q))
    );
  }, [products, category, deferredQuery]);

  const inCartCount = useMemo(() => {
    const m = new Map<string, number>();
    for (const l of lines) m.set(l.productId, (m.get(l.productId) ?? 0) + 1);
    return m;
  }, [lines]);

  // The bill drawer has nothing to show once the bill is empty.
  useEffect(() => {
    if (lines.length === 0) setBillOpen(false);
  }, [lines.length]);

  const handleProductClick = useCallback(
    (p: Product) => {
      // If length-based material OR packet/discrete item with breakable pieces, open selector modal
      const isBreakable = isPackUnit(p.baseUnit) || (p.packQuantity && p.packQuantity > 1);
      if (p.isLengthBased || isBreakable) {
        setEditingLine(null);
        setActiveCutProduct(p);
      } else {
        // Simple discrete unit: add 1 unit directly
        dispatch({ type: 'add', product: p });
        toast(`Added ${p.name} to bill`);
      }
    },
    [dispatch, toast]
  );

  const handleSearchEnter = () => {
    const code = query.trim();
    if (!code) return;
    const match = products.find((p) => p.barcode === code);
    if (match) {
      handleProductClick(match);
      setQuery('');
    } else if (filtered.length === 1) {
      handleProductClick(filtered[0]);
      setQuery('');
    }
  };

  const closeCutModal = () => {
    setActiveCutProduct(null);
    setEditingLine(null);
  };

  const handleConfirmCut = (p: Product, unit: string, qty: number, inches: number, customPrice?: number) => {
    if (editingLine) {
      dispatch({
        type: 'updateLine',
        oldKey: lineKey(editingLine),
        soldUnit: unit,
        inputQty: qty,
        inputInches: inches,
        customPrice,
      });
      toast(`Updated ${p.name}`);
    } else {
      dispatch({ type: 'add', product: p, soldUnit: unit, inputQty: qty, inputInches: inches, customPrice });
      toast(`Added ${p.name} to bill`);
    }
    closeCutModal();
  };

  const handleEditExistingLine = useCallback(
    (line: CartLine) => {
      const p = products.find((prod) => prod.id === line.productId);
      if (!p) return;
      setEditingLine(line);
      setActiveCutProduct(p);
    },
    [products]
  );

  const handleAddQuickCustomProduct = (p: Product, qty: number, saveToCatalog: boolean) => {
    if (saveToCatalog) {
      // The piece being sold is on hand at this shop; nothing is assumed anywhere else.
      p = { ...p, stock: { [outlet.id]: qty } };
      quickAddProduct(p);
    }
    dispatch({ type: 'add', product: p, inputQty: qty, soldUnit: p.baseUnit });
    toast(`Added ${p.name} to bill`);
  };

  const showReceipt = (order: Order, autoPrint: boolean, openDrawer = false) => {
    setPrintOnOpen(autoPrint);
    setDrawerOnOpen(openDrawer);
    setReceipt(order);
  };

  const handleSaveAsUnpaid = () => {
    if (lines.length === 0) return;
    const order = checkout({
      lines,
      outletId: outlet.id,
      customer,
      method: 'cash',
      status: 'pending',
      paid: { cash: 0, card: 0, credit: 0 },
      tendered: 0,
      customDiscount: totals.customDiscount,
      customTotal: totals.isOverridden ? totals.total : undefined,
      note: 'Saved as pending bill for later payment / collection',
      cashierName: user?.name ?? 'Cashier',
    });
    dispatch({ type: 'clear' });
    toast(`Bill ${order.invoiceNo} saved in Unpaid Bills`);
    showReceipt(order, false);
  };

  const onPaid = (order: Order) => {
    setPayOpen(false);
    dispatch({ type: 'clear' });
    showReceipt(order, settings.autoPrint, shouldOpenDrawer(order));
  };

  const cartPanel = (
    <CartPanel
      onPay={() => setPayOpen(true)}
      onSavePending={handleSaveAsUnpaid}
      onPickCustomer={() => setPickerOpen(true)}
      customer={customer}
      onEditCut={handleEditExistingLine}
    />
  );

  return (
    <div className="flex h-full gap-3 px-3 pb-3 lg:p-0">
      {/* Products catalog section */}
      <section className="glass flex min-w-0 flex-1 flex-col rounded-3xl md:order-2 xl:order-1">
        {/* Search Bar & Quick Custom Item Action */}
        <div className="space-y-3 p-3 pb-2 sm:p-4 sm:pb-3">
          <div className="flex gap-2">
            <div className="relative flex-1">
              <Search className="pointer-events-none absolute top-1/2 left-4 size-[18px] -translate-y-1/2 text-brand-400" />
              <input
                ref={searchRef}
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                onKeyDown={(e) => e.key === 'Enter' && handleSearchEnter()}
                placeholder="Search materials, carpets, hardware or scan barcode…"
                className="field h-12 rounded-2xl pr-10 pl-11 text-[15px] sm:pr-28"
                enterKeyHint="search"
              />
              {query ? (
                <button
                  onClick={() => setQuery('')}
                  className="absolute top-1/2 right-2 flex size-8 -translate-y-1/2 items-center justify-center rounded-lg text-slate-400 hover:bg-white hover:text-slate-700"
                  aria-label="Clear search"
                >
                  <X className="size-4" />
                </button>
              ) : (
                <div className="pointer-events-none absolute top-1/2 right-3 hidden -translate-y-1/2 items-center gap-1.5 text-xs font-medium text-slate-400 sm:flex">
                  <ScanBarcode className="size-4" />
                  <span>Barcode</span>
                </div>
              )}
            </div>

            {/* Quick Uncataloged Custom Item Button */}
            <Button
              variant="secondary"
              size="md"
              icon={Plus}
              onClick={() => setQuickItemOpen(true)}
              className="h-12 shrink-0 font-bold max-sm:px-2.5"
              title="Create & punch an uncataloged custom item immediately"
            >
              <span className="hidden sm:inline">+ Custom Item</span>
              <span className="sm:hidden">+ Item</span>
            </Button>
          </div>

          {/* Category Tabs */}
          <div className="no-scrollbar -mx-3 flex gap-2 overflow-x-auto px-3 pb-1 text-xs sm:-mx-4 sm:px-4">
            {['All', ...CATEGORIES].map((c) => (
              <button
                key={c}
                onClick={() => setCategory(c)}
                className={cx(
                  'shrink-0 rounded-xl px-3 py-1.5 font-semibold whitespace-nowrap transition-colors',
                  category === c
                    ? 'bg-brand-600 text-white shadow-md shadow-brand-600/30'
                    : 'bg-white/70 text-slate-700 ring-1 ring-brand-100 hover:bg-white'
                )}
              >
                {c}
              </button>
            ))}
          </div>
        </div>

        {/* Product Grid */}
        <div className={cx('min-h-0 flex-1 overflow-y-auto overscroll-contain p-3 pt-1 sm:p-4 sm:pt-1', lines.length > 0 && 'pb-24 md:pb-4')}>
          <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-3 sm:gap-3 md:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 2xl:grid-cols-5">
            {filtered.map((p) => (
              <ProductTile
                key={p.id}
                product={p}
                stock={p.stock[outlet.id] ?? 0}
                elsewhere={otherOutlets.map((o) => `${o.isWarehouse ? 'Warehouse' : o.shortName}|${num(p.stock[o.id] ?? 0)}`).join(';')}
                inCart={inCartCount.get(p.id) ?? 0}
                lowLevel={reorderLevelOf(p, settings)}
                onAdd={handleProductClick}
              />
            ))}
          </div>

          {filtered.length === 0 && (
            <EmptyState icon={PackageSearch} title="No materials matched your filter" text="Try changing the category, searching by barcode or adding a custom item." />
          )}
        </div>
      </section>

      {/* Bill panel: its own column from tablets up, left of the products on tablets */}
      <aside className="glass hidden min-h-0 w-[320px] shrink-0 flex-col overflow-hidden rounded-3xl md:order-1 md:flex lg:w-[360px] xl:order-2 xl:w-96">
        {cartPanel}
      </aside>

      {/* Phones: summary bar that opens the bill as a bottom sheet */}
      {lines.length > 0 && !billOpen && (
        <div className="fixed inset-x-3 bottom-3 z-30 pb-[env(safe-area-inset-bottom)] md:hidden">
          <div className="glass-strong animate-rise mx-auto flex max-w-2xl items-center gap-2 rounded-2xl p-2">
            <button onClick={() => setBillOpen(true)} className="flex min-w-0 flex-1 items-center gap-3 rounded-xl px-2 py-1 text-left">
              <span className="relative flex size-10 shrink-0 items-center justify-center rounded-xl bg-brand-100 text-brand-700">
                <ShoppingBag className="size-5" />
                <span className="absolute -top-1.5 -right-1.5 flex h-5 min-w-5 items-center justify-center rounded-full bg-brand-600 px-1 text-[10px] font-bold text-white">
                  {totals.items}
                </span>
              </span>
              <span className="min-w-0">
                <span className="block text-[11px] font-semibold text-slate-500">View bill{customer ? ` · ${customer.name}` : ''}</span>
                <span className="block truncate text-base font-bold text-slate-900 tabular-nums">{lkr(totals.total)}</span>
              </span>
            </button>
            <Button variant="primary" size="lg" onClick={() => setPayOpen(true)}>
              Charge
            </Button>
          </div>
        </div>
      )}

      {billOpen && (
        <div className="fixed inset-0 z-40 md:hidden">
          <div className="animate-fade absolute inset-0 bg-black/30 backdrop-blur-[2px]" onClick={() => setBillOpen(false)} />
          <div className="glass-strong animate-rise absolute inset-x-0 bottom-0 mx-auto flex h-[88dvh] max-w-2xl flex-col overflow-hidden rounded-t-3xl pb-[env(safe-area-inset-bottom)]">
            <div className="flex shrink-0 justify-center pt-2">
              <button onClick={() => setBillOpen(false)} className="h-1.5 w-12 rounded-full bg-slate-300" aria-label="Close bill" />
            </div>
            <div className="min-h-0 flex-1">{cartPanel}</div>
          </div>
        </div>
      )}

      {/* Cut, Measurement & Packet/Pieces Selector Modal */}
      <CutSelectorModal product={activeCutProduct} editing={editingLine} onConfirm={handleConfirmCut} onClose={closeCutModal} />

      {/* Quick Custom Product Modal */}
      <QuickItemModal open={quickItemOpen} onClose={() => setQuickItemOpen(false)} onAdd={handleAddQuickCustomProduct} />

      {/* Customer Picker Modal */}
      <CustomerPicker
        open={pickerOpen}
        onClose={() => setPickerOpen(false)}
        onPick={(c: Customer | null) => {
          dispatch({ type: 'customer', customerId: c?.id ?? null });
          setPickerOpen(false);
        }}
      />

      {/* Payment Modal */}
      {payOpen && <PaymentModal totals={totals} lines={lines} customer={customer} onClose={() => setPayOpen(false)} onPaid={onPaid} />}

      {/* Receipt Modal */}
      {receipt && <ReceiptModal order={receipt} autoPrint={printOnOpen} openDrawer={drawerOnOpen} onClose={() => setReceipt(null)} />}
    </div>
  );
};
