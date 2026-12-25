import React, { createContext, useCallback, useContext, useEffect, useMemo, useReducer, useRef } from 'react';
import type { CartLine, Product } from '../../types/pos';
import { useStore } from '../../context/StoreContext';
import { cartTotals, lineKey, type Totals } from '../../lib/totals';
import { convertToBaseUnit, type ConversionSettings } from '../../lib/conversions';

const CART_KEY = 'deenleather.cart';

interface CartState {
  lines: CartLine[];
  customerId: string | null;
  customDiscount?: number;
  customTotal?: number;
}

export type CartAction =
  | {
      type: 'add';
      product: Product;
      soldUnit?: string;
      inputQty?: number;
      inputInches?: number;
      customPrice?: number;
      discountAmount?: number;
    }
  | {
      type: 'updateLine';
      oldKey: string;
      soldUnit: string;
      inputQty: number;
      inputInches?: number;
      customPrice?: number;
      discountAmount?: number;
      lineNotes?: string;
    }
  | { type: 'qty'; key: string; qty: number }
  | { type: 'discount'; key: string; percent: number }
  | { type: 'lineDiscountAmount'; key: string; amount: number }
  | { type: 'cartDiscount'; amount?: number }
  | { type: 'customTotal'; total?: number }
  | { type: 'remove'; key: string }
  | { type: 'customer'; customerId: string | null }
  | { type: 'clear' };

/** Every action reaching the reducer carries the shop's current conversion factors. */
type InternalAction = CartAction & { conv?: ConversionSettings };

let lineSeq = 0;
const newLineId = () => `ln-${Date.now().toString(36)}-${(lineSeq++).toString(36)}`;

export const createLine = (
  p: Product,
  soldUnit: string = p.baseUnit,
  inputQty: number = 1,
  inputInches: number = 0,
  customPrice?: number,
  conv?: ConversionSettings,
  discountAmount?: number
): CartLine => {
  const { baseQty, displayQtyString } = convertToBaseUnit(inputQty, soldUnit, inputInches, p.baseUnit, conv, p.packQuantity);

  return {
    lineId: newLineId(),
    productId: p.id,
    name: p.name,
    brand: p.brand,
    category: p.category,
    colour: p.colour,
    image: p.image,
    imageUrl: p.imageUrl,
    baseUnit: p.baseUnit,
    soldUnit,
    inputQty,
    inputInches,
    qty: baseQty,
    displayQtyString,
    unitPrice: p.price,
    customPrice,
    costPrice: p.costPrice,
    taxRate: p.taxRate,
    discountPercent: 0,
    discountAmount,
    packQuantity: p.packQuantity,
  };
};

const reducer = (s: CartState, a: InternalAction): CartState => {
  switch (a.type) {
    case 'add': {
      const p = a.product;
      const unit = a.soldUnit ?? p.baseUnit;
      const inputQty = a.inputQty ?? 1;
      const inches = a.inputInches ?? 0;

      // Packets, cans, pieces: tapping again adds to the same row. Cut-to-size materials
      // always get a new row, because each cut is a separate piece for the customer.
      const existingIndex = p.isLengthBased
        ? -1
        : s.lines.findIndex((l) => l.productId === p.id && l.soldUnit === unit && l.customPrice === a.customPrice);
      if (existingIndex >= 0) {
        return {
          ...s,
          customTotal: undefined,
          lines: s.lines.map((l, i) => {
            if (i !== existingIndex) return l;
            const next = l.inputQty + inputQty;
            const { baseQty, displayQtyString } = convertToBaseUnit(next, l.soldUnit, 0, l.baseUnit, a.conv, l.packQuantity);
            return { ...l, inputQty: next, qty: baseQty, displayQtyString };
          }),
        };
      }

      const newLine = createLine(p, unit, inputQty, inches, a.customPrice, a.conv, a.discountAmount);
      return { ...s, customTotal: undefined, lines: [...s.lines, newLine] };
    }

    case 'updateLine': {
      return {
        ...s,
        customTotal: undefined,
        lines: s.lines.map((l) => {
          if (lineKey(l) !== a.oldKey) return l;
          const { baseQty, displayQtyString } = convertToBaseUnit(a.inputQty, a.soldUnit, a.inputInches, l.baseUnit, a.conv, l.packQuantity);
          return {
            ...l,
            lineId: l.lineId ?? newLineId(),
            soldUnit: a.soldUnit,
            inputQty: a.inputQty,
            inputInches: a.inputInches,
            qty: baseQty,
            displayQtyString,
            customPrice: a.customPrice,
            discountAmount: a.discountAmount ?? l.discountAmount,
            lineNotes: a.lineNotes !== undefined ? a.lineNotes : l.lineNotes,
          };
        }),
      };
    }

    case 'qty': {
      return {
        ...s,
        customTotal: undefined,
        lines:
          a.qty <= 0
            ? s.lines.filter((l) => lineKey(l) !== a.key)
            : s.lines.map((l) => {
                if (lineKey(l) !== a.key) return l;
                const { baseQty, displayQtyString } = convertToBaseUnit(a.qty, l.soldUnit, l.inputInches, l.baseUnit, a.conv, l.packQuantity);
                return {
                  ...l,
                  inputQty: a.qty,
                  qty: baseQty,
                  displayQtyString,
                };
              }),
      };
    }

    case 'lineDiscountAmount':
      return {
        ...s,
        customTotal: undefined,
        lines: s.lines.map((l) => (lineKey(l) === a.key ? { ...l, discountAmount: a.amount, discountPercent: 0 } : l)),
      };

    case 'cartDiscount':
      return {
        ...s,
        customDiscount: a.amount,
        customTotal: undefined,
      };

    case 'customTotal':
      return {
        ...s,
        customTotal: a.total,
        customDiscount: undefined,
      };

    case 'discount':
      return {
        ...s,
        customTotal: undefined,
        lines: s.lines.map((l) => (lineKey(l) === a.key ? { ...l, discountPercent: a.percent, discountAmount: undefined } : l)),
      };

    case 'remove':
      return { ...s, customTotal: undefined, lines: s.lines.filter((l) => lineKey(l) !== a.key) };

    case 'customer':
      return { ...s, customerId: a.customerId };

    case 'clear':
      return { lines: [], customerId: null };
  }
};

const load = (): CartState => {
  try {
    const raw = sessionStorage.getItem(CART_KEY);
    if (raw) return JSON.parse(raw) as CartState;
  } catch {
    // ignore
  }
  return { lines: [], customerId: null };
};

const StateCtx = createContext<(CartState & { totals: Totals }) | null>(null);
const DispatchCtx = createContext<((a: CartAction) => void) | null>(null);

export const CartProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const [state, dispatch] = useReducer(reducer, undefined, load);
  const { settings } = useStore();
  const convRef = useRef(settings.conversions);
  convRef.current = settings.conversions;
  const send = useCallback((a: CartAction) => dispatch({ ...a, conv: convRef.current }), []);
  const totals = useMemo(() => cartTotals(state.lines, { cartDiscountAmount: state.customDiscount, customTotal: state.customTotal }), [state.lines, state.customDiscount, state.customTotal]);

  useEffect(() => {
    try {
      sessionStorage.setItem(CART_KEY, JSON.stringify(state));
    } catch {
      // ignore
    }
  }, [state]);

  const value = useMemo(() => ({ ...state, totals }), [state, totals]);

  return (
    <DispatchCtx.Provider value={send}>
      <StateCtx.Provider value={value}>{children}</StateCtx.Provider>
    </DispatchCtx.Provider>
  );
};

export const useCart = () => {
  const ctx = useContext(StateCtx);
  if (!ctx) throw new Error('useCart must be used within CartProvider');
  return ctx;
};

export const useCartDispatch = () => {
  const ctx = useContext(DispatchCtx);
  if (!ctx) throw new Error('useCartDispatch must be used within CartProvider');
  return ctx;
};
