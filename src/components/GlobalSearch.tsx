import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  Boxes,
  CircleAlert,
  Clock,
  Command,
  FileText,
  Package,
  Plus,
  Receipt,
  Search,
  Sparkles,
  Tag,
  Truck,
  Users,
  X,
} from 'lucide-react';
import type { Customer, Order, Product, Supplier } from '../types/pos';
import { useStore } from '../context/StoreContext';
import { dateTime, lkr, num } from '../lib/format';
import { unitShort } from '../lib/conversions';
import { reorderLevelOf } from '../lib/purchasing';
import { getDevice } from '../lib/device';
import { Badge, cx, ProductImage } from './ui';
import { answerFrom, cleanFilters, type AskAnswer } from '../lib/ask';
import { api } from '../lib/auth';
import { useAuth } from '../context/AuthContext';
import { useHideTotals } from '../context/useHideTotals';
import { ReceiptModal } from './Receipt';

/** Ctrl+K / Cmd+K toggles the search dialog from anywhere in a portal. */
export const useSearchHotkey = (setOpen: React.Dispatch<React.SetStateAction<boolean>>) => {
  useEffect(() => {
    const handleKey = (e: KeyboardEvent) => {
      if (getDevice().shortcuts && (e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        setOpen((o) => !o);
      }
    };
    window.addEventListener('keydown', handleKey);
    return () => window.removeEventListener('keydown', handleKey);
  }, [setOpen]);
};

interface GlobalSearchProps {
  open: boolean;
  onClose: () => void;
  onSelectProduct?: (p: Product) => void;
  onSelectCustomer?: (c: Customer) => void;
  onSelectSupplier?: (s: Supplier) => void;
  onSelectOrder?: (o: Order) => void;
  /** Opens the page for results that have no detail view here. */
  onOpen?: (page: 'papers' | 'expenses' | 'purchases') => void;
}

export const GlobalSearch: React.FC<GlobalSearchProps> = ({
  open,
  onClose,
  onSelectProduct,
  onSelectCustomer,
  onSelectSupplier,
  onSelectOrder,
  onOpen,
}) => {
  const store = useStore();
  const { products, orders, customers, suppliers, settings } = store;
  const { user } = useAuth();
  const [asked, setAsked] = useState<{ question: string; busy?: boolean; error?: string; result?: AskAnswer } | null>(null);
  const [query, setQuery] = useState('');
  const [filter, setFilter] = useState<'all' | 'products' | 'orders' | 'customers' | 'suppliers'>('all');
  const [activeReceipt, setActiveReceipt] = useState<Order | null>(null);
  const inputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (open) {
      setTimeout(() => inputRef.current?.focus(), 50);
    } else {
      setQuery('');
      setAsked(null);
    }
  }, [open]);

  // Escape closes the search (unless a receipt opened from it is on top).
  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !activeReceipt) onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open, onClose, activeReceipt]);

  const hideTotals = useHideTotals();
  const question = query.trim();
  const canAsk = question.length >= 3;
  const askAi = async () => {
    if (!canAsk || asked?.busy) return;
    setAsked({ question, busy: true });
    // The answer only counts if the question is still the one on screen.
    const finish = (a: { error?: string; result?: AskAnswer }) => setAsked((now) => (now?.question === question ? { question, ...a } : now));
    try {
      const { filters } = await api<{ filters: unknown }>('/api/ask', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ question }) });
      const f = cleanFilters(filters);
      if (user?.role !== 'admin' && (f.show === 'profit' || ['suppliers', 'expenses', 'purchases'].includes(f.about))) return finish({ error: 'Only the admin can see that.' });
      // Otherwise the answer would add up the takings the other screens leave out.
      if (hideTotals && !(['products', 'customers'].includes(f.about) && ['list', 'count'].includes(f.show))) return finish({ error: 'Only the admin can see totals.' });
      finish({ result: answerFrom(f, store) });
    } catch (e) {
      finish({ error: navigator.onLine ? (e instanceof Error ? e.message : 'The AI did not answer') : 'Asking needs the internet. Normal search still works.' });
    }
  };
  const answer = asked && asked.question === question ? asked : null;
  const openRow = (about: AskAnswer['about'], id: string) => {
    if (about === 'bills') {
      const order = orders.find((o) => o.id === id);
      if (order) setActiveReceipt(order);
      return;
    }
    if (about === 'products') {
      const p = products.find((x) => x.id === id);
      if (p) onSelectProduct?.(p);
    } else if (about === 'customers') onSelectCustomer?.(customers.find((c) => c.id === id)!);
    else if (about === 'suppliers') onSelectSupplier?.(suppliers.find((s) => s.id === id)!);
    else onOpen?.(about);
    onClose();
  };

  const q = query.trim().toLowerCase();

  const matchedProducts = useMemo(() => {
    if (!q && filter !== 'products') return products.slice(0, 5);
    return products
      .filter(
        (p) =>
          !q ||
          p.name.toLowerCase().includes(q) ||
          p.brand.toLowerCase().includes(q) ||
          p.category.toLowerCase().includes(q) ||
          p.barcode.includes(q) ||
          p.materialType?.toLowerCase().includes(q) ||
          p.colour?.toLowerCase().includes(q)
      )
      .slice(0, 10);
  }, [products, q, filter]);

  const matchedOrders = useMemo(() => {
    if (!q && filter !== 'orders') return orders.slice(0, 5);
    return orders
      .filter(
        (o) =>
          !q ||
          o.invoiceNo.toLowerCase().includes(q) ||
          o.customerName?.toLowerCase().includes(q) ||
          o.customerPhone?.includes(q) ||
          o.cashierName.toLowerCase().includes(q) ||
          o.note?.toLowerCase().includes(q)
      )
      .slice(0, 8);
  }, [orders, q, filter]);

  const matchedCustomers = useMemo(() => {
    if (!q && filter !== 'customers') return customers.slice(0, 4);
    return customers
      .filter(
        (c) =>
          !q ||
          c.name.toLowerCase().includes(q) ||
          c.phone.includes(q) ||
          c.companyName?.toLowerCase().includes(q) ||
          c.address?.toLowerCase().includes(q)
      )
      .slice(0, 6);
  }, [customers, q, filter]);

  const matchedSuppliers = useMemo(() => {
    if (!q && filter !== 'suppliers') return suppliers.slice(0, 4);
    return suppliers
      .filter(
        (s) =>
          !q ||
          s.name.toLowerCase().includes(q) ||
          s.contactPerson.toLowerCase().includes(q) ||
          s.phone.includes(q) ||
          s.materialsSupplied.toLowerCase().includes(q)
      )
      .slice(0, 6);
  }, [suppliers, q, filter]);

  if (!open) return null;

  return (
    <>
      <div
        className="fixed inset-0 z-50 flex items-start justify-center bg-black/40 p-3 pt-[max(0.75rem,env(safe-area-inset-top))] backdrop-blur-sm sm:p-6 sm:pt-20"
        onClick={(e) => e.target === e.currentTarget && onClose()}
      >
        <div className="animate-rise relative flex max-h-[calc(100dvh-1.5rem)] w-full max-w-3xl flex-col overflow-hidden rounded-3xl bg-white/95 shadow-2xl ring-1 ring-black/10 backdrop-blur-md sm:max-h-[80dvh]">
          {/* Header Search Input */}
          <div className="relative flex items-center border-b border-brand-100/80 px-4 py-3 sm:px-6">
            <Search className="size-5 text-brand-500" />
            <input
              ref={inputRef}
              type="text"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              onKeyDown={(e) => e.key === 'Enter' && !e.nativeEvent.isComposing && void askAi()}
              placeholder="Search, or ask a question…"
              className="ml-3 h-10 min-w-0 flex-1 bg-transparent text-base font-semibold text-slate-800 placeholder:text-slate-400 focus:outline-none"
            />
            {query && (
              <button
                onClick={() => setQuery('')}
                className="mr-2 flex size-6 items-center justify-center rounded-full text-slate-400 hover:bg-slate-100 hover:text-slate-600"
                aria-label="Clear search"
              >
                <X className="size-3.5" />
              </button>
            )}
            <div className="hidden items-center gap-1.5 rounded-lg bg-slate-100 px-2 py-1 text-[11px] font-bold text-slate-500 sm:flex">
              <span>ESC</span>
            </div>
            <button
              onClick={onClose}
              className="ml-3 flex size-8 items-center justify-center rounded-xl text-slate-400 hover:bg-slate-100 hover:text-slate-700"
              aria-label="Close search"
            >
              <X className="size-5" />
            </button>
          </div>

          {/* Filter Pills */}
          <div className="no-scrollbar flex items-center gap-1.5 overflow-x-auto border-b border-brand-100/50 bg-slate-50/60 px-4 py-2 text-xs sm:px-6">
            <span className="mr-1 hidden font-semibold text-slate-400 sm:inline">Filter:</span>
            {[
              { id: 'all', label: 'All Results' },
              { id: 'products', label: `Products (${products.length})` },
              { id: 'orders', label: `Bills (${orders.length})` },
              { id: 'customers', label: `Customers (${customers.length})` },
              { id: 'suppliers', label: `Suppliers (${suppliers.length})` },
            ].map((f) => (
              <button
                key={f.id}
                onClick={() => setFilter(f.id as any)}
                className={cx(
                  'rounded-xl px-2.5 py-1 font-semibold transition-colors whitespace-nowrap',
                  filter === f.id
                    ? 'bg-brand-600 text-white shadow-sm'
                    : 'bg-white text-slate-600 ring-1 ring-brand-100 hover:bg-brand-50 hover:text-brand-700'
                )}
              >
                {f.label}
              </button>
            ))}
          </div>

          {/* Results List */}
          <div className="flex-1 space-y-5 overflow-y-auto p-4 sm:p-6">
            {canAsk && !answer && (
              <button onClick={askAi} className="flex w-full items-center gap-3 rounded-2xl bg-brand-50 p-3 text-left ring-1 ring-brand-200 transition-colors hover:bg-brand-100">
                <Sparkles className="size-5 shrink-0 text-brand-600" />
                <span className="min-w-0 flex-1 truncate text-sm font-semibold text-brand-800">Ask AI: {question}</span>
                <span className="hidden text-xs text-brand-700 sm:inline">Enter</span>
              </button>
            )}
            {!question && <p className="text-xs text-slate-500">You can also ask, for example: sales at Liberty Rexine this week, brown rexine running low, who owes the most.</p>}
            {answer && (
              <div className="rounded-2xl bg-brand-50 p-4 ring-1 ring-brand-200" aria-live="polite">
                {answer.busy && <p className="text-sm font-medium text-brand-800">Working it out…</p>}
                {answer.error && <p className="text-sm font-medium text-rose-700">{answer.error}</p>}
                {answer.result && (
                  <>
                    <p className="text-lg font-bold text-slate-900">{answer.result.answer}</p>
                    <p className="mt-0.5 text-xs text-slate-600">Looked for: {answer.result.understood}</p>
                    {answer.result.rows.length > 0 && (
                      <ul className="mt-3 divide-y divide-brand-100 overflow-hidden rounded-xl bg-white">
                        {answer.result.rows.map((r) => (
                          <li key={r.id}>
                            <button onClick={() => openRow(answer.result!.about, r.id)} className="flex w-full items-center justify-between gap-3 px-3 py-2.5 text-left hover:bg-brand-50">
                              <span className="min-w-0">
                                <span className="block truncate text-sm font-semibold text-slate-900">{r.title}</span>
                                <span className="block truncate text-xs text-slate-500">{r.sub}</span>
                              </span>
                              <span className="shrink-0 text-xs font-semibold text-slate-800 tabular-nums">{r.right}</span>
                            </button>
                          </li>
                        ))}
                      </ul>
                    )}
                    {answer.result.found > answer.result.rows.length && <p className="mt-2 text-xs text-slate-600">Showing the first {answer.result.rows.length} of {answer.result.found}.</p>}
                  </>
                )}
              </div>
            )}

            {/* Products Section */}
            {(filter === 'all' || filter === 'products') && matchedProducts.length > 0 && (
              <div>
                <div className="mb-2 flex items-center justify-between text-xs font-bold uppercase tracking-wider text-slate-400">
                  <span className="flex items-center gap-1.5">
                    <Package className="size-3.5 text-brand-500" /> Products & Materials
                  </span>
                  <span>{matchedProducts.length} shown</span>
                </div>
                <div className="divide-y divide-brand-100/60 rounded-2xl bg-white ring-1 ring-brand-100/80 shadow-sm overflow-hidden">
                  {matchedProducts.map((p) => {
                    const totalStock = Object.values(p.stock).reduce((a, b) => a + b, 0);
                    return (
                      <div
                        key={p.id}
                        onClick={() => {
                          onSelectProduct?.(p);
                          onClose();
                        }}
                        className="flex cursor-pointer items-center justify-between gap-3 p-3 transition-colors hover:bg-brand-50/60"
                      >
                        <div className="flex items-center gap-3 min-w-0">
                          <span className="flex size-10 shrink-0 items-center justify-center overflow-hidden rounded-xl bg-brand-50 text-2xl ring-1 ring-brand-100/60">
                            <ProductImage src={p.imageUrl} />
                          </span>
                          <div className="min-w-0">
                            <div className="flex min-w-0 items-center gap-2">
                              <span className="truncate text-sm font-bold text-slate-900">{p.name}</span>
                              <Badge tone="brand" className="max-md:hidden">{p.category}</Badge>
                            </div>
                            <div className="truncate text-xs text-slate-500">
                              {p.brand}
                              {p.colour && ` · ${p.colour}`}
                              <span className="hidden sm:inline">{p.materialType && ` · ${p.materialType}`} · SKU {p.barcode}</span>
                            </div>
                          </div>
                        </div>

                        <div className="shrink-0 text-right">
                          <div className="text-sm font-bold text-slate-900">
                            {lkr(p.price)} <span className="text-xs font-normal text-slate-500">/ {p.baseUnit}</span>
                          </div>
                          <div className="text-xs font-medium text-slate-500">
                            <span className="hidden sm:inline">Total stock: </span>
                            <span className={totalStock <= reorderLevelOf(p, settings) ? 'font-bold text-amber-600' : 'text-slate-800'}>
                              {num(totalStock)} {unitShort(p.baseUnit)}
                            </span>
                          </div>
                        </div>
                      </div>
                    );
                  })}
                </div>
              </div>
            )}

            {/* Orders / Bills Section */}
            {(filter === 'all' || filter === 'orders') && matchedOrders.length > 0 && (
              <div>
                <div className="mb-2 flex items-center justify-between text-xs font-bold uppercase tracking-wider text-slate-400">
                  <span className="flex items-center gap-1.5">
                    <Receipt className="size-3.5 text-brand-500" /> Bills & Receipts
                  </span>
                  <span>{matchedOrders.length} shown</span>
                </div>
                <div className="divide-y divide-brand-100/60 rounded-2xl bg-white ring-1 ring-brand-100/80 shadow-sm overflow-hidden">
                  {matchedOrders.map((o) => (
                    <div
                      key={o.id}
                      onClick={() => {
                        setActiveReceipt(o);
                        onSelectOrder?.(o);
                      }}
                      className="flex cursor-pointer items-center justify-between gap-3 p-3 transition-colors hover:bg-brand-50/60"
                    >
                      <div className="min-w-0">
                        <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
                          <span className="font-mono text-sm font-bold text-slate-900">{o.invoiceNo}</span>
                          <Badge
                            tone={
                              o.status === 'paid'
                                ? 'good'
                                : o.status === 'pending'
                                ? 'bad'
                                : o.status === 'credit'
                                ? 'warn'
                                : 'neutral'
                            }
                          >
                            {o.status === 'pending'
                              ? 'Pending / Unpaid'
                              : o.status === 'credit'
                              ? 'On Credit'
                              : o.status === 'paid'
                              ? 'Paid'
                              : 'Cancelled'}
                          </Badge>
                          {o.source === 'remote_owner' && (
                            <span className="rounded bg-sky-50 px-1.5 py-0.5 text-[10px] font-bold text-sky-700 ring-1 ring-sky-200">
                              Remote / Home
                            </span>
                          )}
                        </div>
                        <div className="truncate text-xs text-slate-500">
                          {o.customerName ?? 'Walk-in Customer'} · {dateTime(o.createdAt)}
                          <span className="hidden sm:inline"> · {o.lines.length} items</span>
                        </div>
                        {o.note && <div className="mt-0.5 text-xs italic text-amber-700 line-clamp-1">{o.note}</div>}
                      </div>

                      <div className="shrink-0 text-right">
                        <div className="text-sm font-bold text-slate-900">{lkr(o.total)}</div>
                        <div className="text-xs capitalize text-slate-500">{o.method.replace('_', ' ')}</div>
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            )}

            {/* Customers Section */}
            {(filter === 'all' || filter === 'customers') && matchedCustomers.length > 0 && (
              <div>
                <div className="mb-2 flex items-center justify-between text-xs font-bold uppercase tracking-wider text-slate-400">
                  <span className="flex items-center gap-1.5">
                    <Users className="size-3.5 text-brand-500" /> Customers & Workshops
                  </span>
                  <span>{matchedCustomers.length} shown</span>
                </div>
                <div className="grid gap-2 sm:grid-cols-2">
                  {matchedCustomers.map((c) => (
                    <div
                      key={c.id}
                      onClick={() => {
                        onSelectCustomer?.(c);
                        onClose();
                      }}
                      className="cursor-pointer rounded-2xl bg-white p-3 ring-1 ring-brand-100/80 shadow-sm transition-colors hover:bg-brand-50/60"
                    >
                      <div className="flex items-center justify-between gap-2">
                        <span className="truncate font-bold text-slate-900">{c.name}</span>
                        {c.balance > 0 ? (
                          <Badge tone="warn">Owes {lkr(c.balance)}</Badge>
                        ) : (
                          <Badge tone="good">Clear Balance</Badge>
                        )}
                      </div>
                      <div className="mt-1 text-xs text-slate-600">
                        {c.companyName && <div className="font-semibold text-brand-700">{c.companyName}</div>}
                        <div>Phone: {c.phone}</div>
                        {c.address && <div className="text-slate-400 truncate">{c.address}</div>}
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            )}

            {/* Suppliers Section */}
            {(filter === 'all' || filter === 'suppliers') && matchedSuppliers.length > 0 && (
              <div>
                <div className="mb-2 flex items-center justify-between text-xs font-bold uppercase tracking-wider text-slate-400">
                  <span className="flex items-center gap-1.5">
                    <Truck className="size-3.5 text-brand-500" /> Material Suppliers
                  </span>
                  <span>{matchedSuppliers.length} shown</span>
                </div>
                <div className="grid gap-2 sm:grid-cols-2">
                  {matchedSuppliers.map((s) => (
                    <div
                      key={s.id}
                      onClick={() => {
                        onSelectSupplier?.(s);
                        onClose();
                      }}
                      className="cursor-pointer rounded-2xl bg-white p-3 ring-1 ring-brand-100/80 shadow-sm transition-colors hover:bg-brand-50/60"
                    >
                      <div className="flex items-center justify-between gap-2">
                        <span className="truncate font-bold text-slate-900">{s.name}</span>
                        {s.balance > 0 ? (
                          <Badge tone="bad">Due {lkr(s.balance)}</Badge>
                        ) : (
                          <Badge tone="good">Settled</Badge>
                        )}
                      </div>
                      <div className="mt-1 text-xs text-slate-600">
                        <div className="font-medium text-slate-700">{s.contactPerson} · {s.phone}</div>
                        <div className="text-brand-600 font-medium truncate">{s.materialsSupplied}</div>
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            )}

            {!answer &&
              matchedProducts.length === 0 &&
              matchedOrders.length === 0 &&
              matchedCustomers.length === 0 &&
              matchedSuppliers.length === 0 && (
                <div className="py-12 text-center text-slate-400">
                  <Search className="mx-auto mb-2 size-8 opacity-40" />
                  <p className="text-sm font-semibold text-slate-600">No matching results found for "{query}"</p>
                  <p className="text-xs text-slate-400">Try searching by material name, customer phone, receipt number, or category.</p>
                </div>
              )}
          </div>

        </div>
      </div>

      {activeReceipt && (
        <ReceiptModal order={activeReceipt} onClose={() => setActiveReceipt(null)} />
      )}
    </>
  );
};
