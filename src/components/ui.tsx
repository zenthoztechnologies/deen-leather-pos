import React, { createContext, useCallback, useContext, useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { CircleAlert, CircleCheck, ImageOff, Info, Layers, Scissors, X } from 'lucide-react';

export const cx = (...c: (string | false | null | undefined)[]) => c.filter(Boolean).join(' ');

/** Renders children outside the app so window.print() outputs only them. */
export const PrintPortal: React.FC<{ children: React.ReactNode }> = ({ children }) =>
  createPortal(<div className="print-root paper">{children}</div>, document.body);

/* ---------- Buttons ---------- */

type ButtonVariant = 'primary' | 'secondary' | 'ghost' | 'danger';
type ButtonSize = 'sm' | 'md' | 'lg';

const variantClass: Record<ButtonVariant, string> = {
  primary: 'btn-primary',
  secondary: 'bg-white/80 text-slate-700 border border-brand-100 hover:bg-white hover:border-brand-200 shadow-sm',
  ghost: 'text-slate-600 hover:bg-white/70 hover:text-brand-700',
  danger: 'bg-rose-600 text-white hover:bg-rose-700 shadow-sm shadow-rose-600/30',
};
const sizeClass: Record<ButtonSize, string> = {
  sm: 'h-8 px-3 text-xs gap-1.5 rounded-xl',
  md: 'h-10 px-4 text-sm gap-2 rounded-xl',
  lg: 'h-12 px-5 text-base gap-2 rounded-2xl',
};

export const Button = React.forwardRef<
  HTMLButtonElement,
  React.ButtonHTMLAttributes<HTMLButtonElement> & { variant?: ButtonVariant; size?: ButtonSize; icon?: React.ElementType }
>(({ variant = 'secondary', size = 'md', icon: Icon, className, children, ...rest }, ref) => (
  <button
    ref={ref}
    {...rest}
    className={cx(
      'inline-flex items-center justify-center font-semibold whitespace-nowrap select-none transition-[background-color,border-color,color,transform,filter] duration-150 active:scale-[0.98] disabled:opacity-45 disabled:active:scale-100',
      variantClass[variant],
      sizeClass[size],
      className
    )}
  >
    {Icon && <Icon className={size === 'sm' ? 'size-3.5' : 'size-4'} />}
    {children}
  </button>
));
Button.displayName = 'Button';

export const IconButton: React.FC<
  React.ButtonHTMLAttributes<HTMLButtonElement> & { icon: React.ElementType; label: string; tone?: 'default' | 'danger' }
> = ({ icon: Icon, label, tone = 'default', className, ...rest }) => (
  <button
    aria-label={label}
    title={label}
    {...rest}
    className={cx(
      'inline-flex size-8 items-center justify-center rounded-lg transition-colors duration-150 disabled:opacity-40',
      tone === 'danger' ? 'text-slate-400 hover:bg-rose-50 hover:text-rose-600' : 'text-slate-500 hover:bg-white hover:text-brand-700',
      className
    )}
  >
    <Icon className="size-4" />
  </button>
);

/* ---------- Product photo ---------- */

/** Product photo filling its box, falling back to a plain placeholder when there is no photo or it fails to load. */
export const ProductImage: React.FC<{ src?: string; alt?: string; className?: string }> = ({ src, alt = '', className }) => {
  const [failed, setFailed] = useState(false);
  useEffect(() => setFailed(false), [src]);
  if (!src || failed) return <ImageOff aria-hidden className={cx('size-[40%] max-h-10 max-w-10 text-brand-300', className)} />;
  return (
    <img
      src={src}
      alt={alt}
      loading="lazy"
      decoding="async"
      draggable={false}
      onError={() => setFailed(true)}
      className={cx('size-full object-cover', className)}
    />
  );
};

/* ---------- Brand ---------- */

export const Logo: React.FC<{ compact?: boolean; subtitle?: string; brand?: { name: string; logo: string } }> = ({ compact, subtitle, brand }) => (
  <div className="flex items-center gap-2.5">
    {brand?.logo ? (
      <img src={brand.logo} alt="" className="size-10 shrink-0 rounded-xl object-contain" />
    ) : (
      <div className="flex size-10 shrink-0 items-center justify-center rounded-2xl bg-gradient-to-br from-amber-600 via-amber-700 to-brand-700 text-white shadow-lg shadow-amber-600/30 font-bold">
        <Layers className="size-5" />
      </div>
    )}
    {!compact && (
      <div className="min-w-0 leading-tight">
        <div className="font-brand text-lg font-bold tracking-tight text-slate-900">{brand?.name ?? 'Leather House'}</div>
        {subtitle ? (
          <div className="truncate text-[11px] font-semibold tracking-wide text-brand-600 uppercase">{subtitle}</div>
        ) : (
          <div className="truncate text-[11px] font-semibold tracking-wide text-amber-700 uppercase">Kandy · Materials</div>
        )}
      </div>
    )}
  </div>
);

/* ---------- Layout bits ---------- */

export const PageHeader: React.FC<{ title: string; subtitle?: React.ReactNode; actions?: React.ReactNode }> = ({ title, subtitle, actions }) => (
  <div className="mb-5 flex flex-wrap items-end justify-between gap-3">
    <div className="min-w-0">
      <h1 className="text-xl font-bold tracking-tight text-slate-900 sm:text-2xl">{title}</h1>
      {subtitle && <p className="mt-1 text-sm text-slate-500">{subtitle}</p>}
    </div>
    {actions && <div className="flex max-w-full flex-wrap items-center gap-2">{actions}</div>}
  </div>
);

export const Panel: React.FC<React.HTMLAttributes<HTMLDivElement> & { title?: string; subtitle?: string; actions?: React.ReactNode; padded?: boolean }> = ({
  title,
  subtitle,
  actions,
  padded = true,
  className,
  children,
  ...rest
}) => (
  <section {...rest} className={cx('glass min-w-0 rounded-3xl', padded && 'p-4 sm:p-5', className)}>
    {(title || actions) && (
      <div className={cx('mb-4 flex flex-wrap items-start justify-between gap-3', !padded && 'px-4 pt-4 sm:px-5 sm:pt-5')}>
        <div className="min-w-0">
          {title && <h2 className="text-[15px] font-bold text-slate-900">{title}</h2>}
          {subtitle && <p className="mt-0.5 text-xs text-slate-500">{subtitle}</p>}
        </div>
        {actions}
      </div>
    )}
    {children}
  </section>
);

/** Labelled form row. Use as="div" when the control is a group of buttons rather than one input. */
export const Field: React.FC<{ label: string; hint?: React.ReactNode; className?: string; as?: 'label' | 'div'; children: React.ReactNode }> = ({
  label,
  hint,
  className,
  as: Tag = 'label',
  children,
}) => (
  <Tag className={cx('block', className)}>
    <span className="mb-1.5 flex items-center justify-between gap-2 text-xs font-semibold text-slate-600">
      <span>{label}</span>
      {hint && <span className="font-medium text-slate-400">{hint}</span>}
    </span>
    {children}
  </Tag>
);

type Tone = 'neutral' | 'brand' | 'good' | 'warn' | 'bad';
const toneClass: Record<Tone, string> = {
  neutral: 'bg-slate-100/80 text-slate-600',
  brand: 'bg-brand-100 text-brand-700',
  good: 'bg-emerald-50 text-emerald-700 ring-1 ring-emerald-200/70',
  warn: 'bg-amber-50 text-amber-700 ring-1 ring-amber-200/70',
  bad: 'bg-rose-50 text-rose-700 ring-1 ring-rose-200/70',
};
export const Badge: React.FC<{ tone?: Tone; children: React.ReactNode; className?: string }> = ({ tone = 'neutral', children, className }) => (
  <span className={cx('inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[11px] font-semibold whitespace-nowrap', toneClass[tone], className)}>
    {children}
  </span>
);

export function Segmented<T extends string>({
  value,
  onChange,
  options,
  size = 'md',
  className,
}: {
  value: T;
  onChange: (v: T) => void;
  options: { value: T; label: string; icon?: React.ElementType }[];
  size?: 'sm' | 'md';
  className?: string;
}) {
  return (
    <div className={cx('no-scrollbar inline-flex max-w-full overflow-x-auto rounded-2xl bg-white/55 p-1 ring-1 ring-brand-100/80', className)} role="tablist">
      {options.map((o) => {
        const active = o.value === value;
        const Icon = o.icon;
        return (
          <button
            key={o.value}
            role="tab"
            aria-selected={active}
            onClick={() => onChange(o.value)}
            className={cx(
              'flex flex-1 shrink-0 items-center justify-center gap-1.5 rounded-xl font-semibold whitespace-nowrap transition-[background-color,color,box-shadow] duration-150',
              size === 'sm' ? 'h-7 px-2.5 text-xs' : 'h-9 px-3.5 text-sm',
              active ? 'bg-white text-brand-700 shadow-sm shadow-brand-900/10' : 'text-slate-500 hover:text-slate-800'
            )}
          >
            {Icon && <Icon className="size-4" />}
            {o.label}
          </button>
        );
      })}
    </div>
  );
}

export const Toggle: React.FC<{ checked: boolean; onChange: (v: boolean) => void; label: string; description?: string }> = ({
  checked,
  onChange,
  label,
  description,
}) => (
  <button type="button" role="switch" aria-checked={checked} onClick={() => onChange(!checked)} className="flex w-full items-center justify-between gap-4 text-left">
    <span>
      <span className="block text-sm font-semibold text-slate-800">{label}</span>
      {description && <span className="mt-0.5 block text-xs text-slate-500">{description}</span>}
    </span>
    <span className={cx('relative h-6 w-11 shrink-0 rounded-full transition-colors duration-200', checked ? 'bg-brand-600' : 'bg-slate-300/80')}>
      <span
        className={cx('absolute top-0.5 left-0.5 size-5 rounded-full bg-white shadow transition-transform duration-200', checked && 'translate-x-5')}
      />
    </span>
  </button>
);

export const EmptyState: React.FC<{ icon: React.ElementType; title: string; text?: string; action?: React.ReactNode }> = ({ icon: Icon, title, text, action }) => (
  <div className="flex flex-col items-center justify-center px-6 py-14 text-center">
    <div className="mb-3 flex size-14 items-center justify-center rounded-2xl bg-white/80 text-brand-400 shadow-sm ring-1 ring-brand-100">
      <Icon className="size-7" />
    </div>
    <p className="text-sm font-bold text-slate-800">{title}</p>
    {text && <p className="mt-1 max-w-xs text-xs text-slate-500">{text}</p>}
    {action && <div className="mt-4">{action}</div>}
  </div>
);

export const Avatar: React.FC<{ text: string; className?: string }> = ({ text, className }) => (
  <div
    className={cx(
      'flex size-9 shrink-0 items-center justify-center rounded-full bg-gradient-to-br from-brand-100 to-amber-100 text-xs font-bold text-brand-700 ring-2 ring-white',
      className
    )}
  >
    {text}
  </div>
);

/* ---------- Modal ---------- */

export const Modal: React.FC<{
  open: boolean;
  onClose: () => void;
  title?: React.ReactNode;
  subtitle?: React.ReactNode;
  icon?: React.ElementType;
  width?: string;
  children: React.ReactNode;
  footer?: React.ReactNode;
  bodyClassName?: string;
}> = ({ open, onClose, title, subtitle, icon: Icon, width = 'max-w-lg', children, footer, bodyClassName }) => {
  const panelRef = useRef<HTMLDivElement>(null);
  const closeRef = useRef(onClose);
  closeRef.current = onClose;

  useEffect(() => {
    if (!open) return;
    // Only the top-most dialog reacts to Escape, so a confirm box inside a form closes on its own.
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== 'Escape') return;
      const dialogs = document.querySelectorAll('[role="dialog"]');
      if (dialogs[dialogs.length - 1] === panelRef.current) closeRef.current();
    };
    window.addEventListener('keydown', onKey);
    // Focus the first input for keyboard-first use at the till.
    const panel = panelRef.current;
    const first =
      panel?.querySelector<HTMLElement>('[data-autofocus]') ?? panel?.querySelector<HTMLElement>('input:not([type=hidden]), textarea, select');
    first?.focus();
    return () => window.removeEventListener('keydown', onKey);
  }, [open]);

  if (!open) return null;
  return (
    <div className="fixed inset-0 z-50 flex items-end justify-center p-0 sm:items-center sm:p-4">
      <div className="animate-fade absolute inset-0 bg-black/30 backdrop-blur-[3px]" onClick={onClose} />
      <div
        ref={panelRef}
        role="dialog"
        aria-modal="true"
        className={cx('glass-strong animate-pop relative flex max-h-[92dvh] w-full flex-col overflow-hidden rounded-t-3xl sm:max-h-[90dvh] sm:rounded-3xl', width)}
      >
        {title && (
          <div className="flex items-start justify-between gap-3 border-b border-brand-100/60 px-5 py-4">
            <div className="flex min-w-0 items-center gap-3">
              {Icon && (
                <div className="flex size-9 shrink-0 items-center justify-center rounded-xl bg-brand-100 text-brand-700">
                  <Icon className="size-[18px]" />
                </div>
              )}
              <div className="min-w-0">
                <h3 className="truncate text-base font-bold text-slate-900">{title}</h3>
                {subtitle && <p className="truncate text-xs text-slate-500">{subtitle}</p>}
              </div>
            </div>
            <IconButton icon={X} label="Close" onClick={onClose} />
          </div>
        )}
        <div className={cx('flex-1 overflow-y-auto px-5 py-4', bodyClassName)}>{children}</div>
        {footer && (
          <div className="flex flex-wrap items-center justify-end gap-2 border-t border-brand-100/60 bg-white/40 px-5 py-3.5 pb-[max(0.875rem,env(safe-area-inset-bottom))]">
            {footer}
          </div>
        )}
      </div>
    </div>
  );
};

/* ---------- Toasts ---------- */

type ToastKind = 'success' | 'error' | 'info';
interface ToastItem {
  id: number;
  kind: ToastKind;
  text: string;
}
const ToastCtx = createContext<(text: string, kind?: ToastKind) => void>(() => {});

export const ToastProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const [items, setItems] = useState<ToastItem[]>([]);
  const push = useCallback((text: string, kind: ToastKind = 'success') => {
    const id = Date.now() + Math.random();
    setItems((prev) => [...prev.slice(-2), { id, kind, text }]);
    window.setTimeout(() => setItems((prev) => prev.filter((t) => t.id !== id)), 2800);
  }, []);
  const icons = { success: CircleCheck, error: CircleAlert, info: Info };
  const colors = { success: 'text-emerald-600', error: 'text-rose-600', info: 'text-brand-600' };
  return (
    <ToastCtx.Provider value={push}>
      {children}
      <div className="pointer-events-none fixed inset-x-0 top-4 z-[60] flex flex-col items-center gap-2 px-4">
        {items.map((t) => {
          const Icon = icons[t.kind];
          return (
            <div key={t.id} className="glass-strong animate-pop flex items-center gap-2.5 rounded-2xl px-4 py-2.5 text-sm font-semibold text-slate-800">
              <Icon className={cx('size-[18px]', colors[t.kind])} />
              {t.text}
            </div>
          );
        })}
      </div>
    </ToastCtx.Provider>
  );
};

export const useToast = () => useContext(ToastCtx);
