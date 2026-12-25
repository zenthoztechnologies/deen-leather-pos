import React, { useCallback, useEffect, useState } from 'react';
import { Cable, Cloud, CloudOff, DoorOpen, Download, Monitor, Moon, Printer, RefreshCw, Sun } from 'lucide-react';
import type { Settings } from '../types/pos';
import { androidApp, setDevice, useDevice, type DevicePrefs } from '../lib/device';
import { connectUsbPrinter, HELPER_DOWNLOAD, listAppPrinters, listHelperPrinters, openCashDrawer, printTestPage, type AppPrinter } from '../lib/printer';
import { useStore } from '../context/StoreContext';
import { connect, getMeta, syncNow, useSyncStatus, type SyncStatus } from '../lib/sync';
import { dateTime } from '../lib/format';
import { Badge, Button, cx, Field, Panel, Segmented, Toggle, useToast } from './ui';

/* ---------- Appearance ---------- */

export const AppearancePanel: React.FC = () => {
  const { theme } = useDevice();
  return (
    <Panel title="Appearance">
      <Field as="div" label="Theme">
        <Segmented
          value={theme}
          onChange={(v) => setDevice({ theme: v })}
          options={[
            { value: 'light', label: 'Light', icon: Sun },
            { value: 'dark', label: 'Dark', icon: Moon },
            { value: 'system', label: 'Automatic', icon: Monitor },
          ]}
        />
      </Field>
    </Panel>
  );
};

/** Small sun / moon button for the top bar. */
export const ThemeButton: React.FC = () => {
  const p = useDevice();
  const dark = p.theme === 'dark' || (p.theme === 'system' && window.matchMedia?.('(prefers-color-scheme: dark)').matches);
  const Icon = dark ? Sun : Moon;
  return (
    <button
      onClick={() => setDevice({ theme: dark ? 'light' : 'dark' })}
      className="flex size-9 shrink-0 items-center justify-center rounded-2xl bg-white/80 text-slate-600 shadow-sm ring-1 ring-brand-100 transition-colors hover:bg-white hover:text-brand-700"
      title={dark ? 'Light mode' : 'Dark mode'}
      aria-label={dark ? 'Switch to light mode' : 'Switch to dark mode'}
    >
      <Icon className="size-4 text-brand-500" />
    </button>
  );
};

/* ---------- Keyboard shortcuts ---------- */

const SHORTCUTS: { keys: string[]; action: string }[] = [
  { keys: ['Ctrl', 'K'], action: 'Open search' },
  { keys: ['Esc'], action: 'Close the open window' },
  { keys: ['Enter'], action: 'Add the first search result to the bill' },
];

export const ShortcutsPanel: React.FC = () => {
  const { shortcuts } = useDevice();
  return (
    <Panel title="Keyboard Shortcuts">
      <div className="space-y-4">
        <Toggle checked={shortcuts} onChange={(v) => setDevice({ shortcuts: v })} label="Use keyboard shortcuts" />
        <div className="divide-y divide-brand-100/60 rounded-2xl bg-white/50 ring-1 ring-brand-100">
          {SHORTCUTS.map((s) => (
            <div key={s.action} className="flex items-center justify-between gap-3 px-3.5 py-2.5 text-sm">
              <span className="text-slate-700">{s.action}</span>
              <span className="flex shrink-0 items-center gap-1">
                {s.keys.map((k) => (
                  <kbd key={k} className="rounded-md bg-white px-1.5 py-0.5 text-[11px] font-bold text-slate-600 shadow-sm ring-1 ring-slate-200">
                    {k}
                  </kbd>
                ))}
              </span>
            </div>
          ))}
        </div>
      </div>
    </Panel>
  );
};

/* ---------- Printer & cash drawer ---------- */

/** Whether the print helper is running on this computer, and the Windows printers it can reach. */
const useHelper = () => {
  const [printers, setPrinters] = useState<string[] | null | 'offline'>(null);
  const refresh = useCallback(() => {
    setPrinters(null);
    listHelperPrinters().then(setPrinters, () => setPrinters('offline'));
  }, []);
  useEffect(refresh, [refresh]);
  return { printers, refresh };
};

const HelperMissing: React.FC<{ onRetry: () => void }> = ({ onRetry }) => (
  <div className="flex flex-wrap items-center gap-2">
    <Badge tone="warn">Print helper not running</Badge>
    <a
      href={HELPER_DOWNLOAD}
      download
      className="inline-flex h-8 items-center gap-1.5 rounded-xl border border-brand-100 bg-white/80 px-3 text-xs font-semibold text-slate-700 shadow-sm hover:bg-white"
    >
      <Download className="size-3.5" />
      Download print helper
    </a>
    <Button size="sm" variant="ghost" icon={RefreshCw} onClick={onRetry}>
      Check again
    </Button>
  </div>
);

const WindowsPrinterPicker: React.FC = () => {
  const p = useDevice();
  const { printers, refresh } = useHelper();
  if (printers === 'offline') return <HelperMissing onRetry={refresh} />;
  const list = printers ?? [];
  // Pick the receipt printer automatically the first time.
  if (printers && !p.printerName) {
    const guess = list.find((n) => /pos|receipt|thermal|80|58|xp-|tm-/i.test(n));
    if (guess) queueMicrotask(() => setDevice({ printerName: guess }));
  }
  return (
    <Field label="Printer">
      <div className="flex gap-2">
        <select
          value={p.printerName ?? ''}
          onChange={(e) => setDevice({ printerName: e.target.value || undefined })}
          disabled={!printers}
          className="field h-10"
        >
          <option value="">{printers ? 'Choose a printer' : 'Looking for printers...'}</option>
          {[...new Set([...(p.printerName ? [p.printerName] : []), ...list])].map((n) => (
            <option key={n} value={n}>
              {n}
            </option>
          ))}
        </select>
        <Button variant="secondary" icon={RefreshCw} onClick={refresh} aria-label="Refresh printers" className="shrink-0 px-3" />
      </div>
    </Field>
  );
};

const ANDROID_APP_DOWNLOAD = '/downloads/DeenLeatherPOS.apk';

/** USB or paired Bluetooth printers, as seen by the Android app. */
const AppPrinterPicker: React.FC<{ type: AppPrinter['type'] }> = ({ type }) => {
  const p = useDevice();
  const [list, setList] = useState<AppPrinter[]>([]);
  const refresh = useCallback(() => setList(listAppPrinters().filter((x) => x.type === type)), [type]);
  useEffect(() => {
    refresh();
    window.addEventListener('deen-printers-changed', refresh);
    return () => window.removeEventListener('deen-printers-changed', refresh);
  }, [refresh]);
  const app = androidApp();
  const btState = type === 'bluetooth' ? app?.bluetoothState?.() : undefined;
  // Coming back from Android's Bluetooth screen: pick up newly paired printers.
  useEffect(() => {
    const onShow = () => document.visibilityState === 'visible' && refresh();
    document.addEventListener('visibilitychange', onShow);
    return () => document.removeEventListener('visibilitychange', onShow);
  }, [refresh]);
  const chosen = p.connection === type ? p.appPrinterId : undefined;
  const options = chosen && !list.some((x) => x.id === chosen) ? [{ type, id: chosen, name: p.appPrinterName ?? chosen }, ...list] : list;
  return (
    <Field as="div" label="Printer">
      <div className="flex gap-2">
        <select
          value={chosen ?? ''}
          onChange={(e) => setDevice({ appPrinterId: e.target.value || undefined, appPrinterName: options.find((x) => x.id === e.target.value)?.name })}
          className="field h-10"
        >
          <option value="">{options.length ? 'Choose a printer' : type === 'usb' ? 'Plug in the USB printer' : 'Pair the printer in Android Bluetooth settings'}</option>
          {options.map((x) => (
            <option key={x.id} value={x.id}>
              {x.name}
            </option>
          ))}
        </select>
        <Button variant="secondary" icon={RefreshCw} onClick={refresh} aria-label="Refresh printers" className="shrink-0 px-3" />
      </div>
      {type === 'bluetooth' && (
        <div className="mt-2 flex flex-wrap gap-2">
          {(btState === 'off' || btState === 'denied') && (
            <Button size="sm" variant="primary" onClick={() => app?.enableBluetooth?.()}>
              Turn on Bluetooth
            </Button>
          )}
          {btState !== 'unsupported' && (
            <Button size="sm" onClick={() => app?.openBluetoothSettings?.()}>
              Pair a printer
            </Button>
          )}
        </div>
      )}
    </Field>
  );
};

const HelperCheck: React.FC = () => {
  const { printers, refresh } = useHelper();
  return printers === 'offline' ? <HelperMissing onRetry={refresh} /> : null;
};

type ReceiptOptions = Pick<Settings, 'paperWidth' | 'autoPrint'>;

export const PrinterPanel: React.FC<{ receipt: ReceiptOptions; onReceiptChange: (patch: Partial<ReceiptOptions>) => void; className?: string }> = ({
  receipt,
  onReceiptChange,
  className,
}) => {
  const p = useDevice();
  const { settings } = useStore();
  const toast = useToast();
  const [busy, setBusy] = useState<'connect' | 'test' | 'drawer' | null>(null);
  const set = (patch: Partial<DevicePrefs>) => setDevice(patch);
  const direct = p.connection !== 'browser';
  const inApp = !!androidApp();
  const onAndroidBrowser = !inApp && /Android/i.test(navigator.userAgent);

  const run = async (what: NonNullable<typeof busy>, fn: () => Promise<unknown>, done: string) => {
    setBusy(what);
    try {
      await fn();
      toast(done);
    } catch (e) {
      // Closing the browser's device chooser is not an error worth showing.
      if (e instanceof Error && e.name === 'NotFoundError') return;
      toast(e instanceof Error ? e.message : 'Printer not reachable', 'error');
    } finally {
      setBusy(null);
    }
  };

  return (
    <Panel title="Printer & Cash Drawer" className={className}>
      <div className="space-y-4">
        <Field as="div" label="This device">
          <Segmented
            value={p.role}
            onChange={(role) => set(role === 'owner' ? { role, cashDrawer: false } : { role })}
            options={[
              { value: 'counter', label: 'Shop counter' },
              { value: 'owner', label: 'Owner device' },
            ]}
          />
        </Field>

        <Field as="div" label="Printer connection">
          <Segmented
            value={p.connection}
            onChange={(connection) => set(inApp ? { connection, appPrinterId: undefined, appPrinterName: undefined } : { connection })}
            options={[
              { value: 'browser', label: 'System print' },
              { value: 'usb', label: 'USB' },
              ...(inApp ? [{ value: 'bluetooth' as const, label: 'Bluetooth' }] : []),
              { value: 'network', label: 'Network' },
            ]}
          />
        </Field>

        {onAndroidBrowser && (
          <a
            href={ANDROID_APP_DOWNLOAD}
            download
            className="inline-flex h-8 items-center gap-1.5 rounded-xl border border-brand-100 bg-white/80 px-3 text-xs font-semibold text-slate-700 shadow-sm hover:bg-white"
          >
            <Download className="size-3.5" />
            Download Android app
          </a>
        )}

        {inApp && (p.connection === 'usb' || p.connection === 'bluetooth') && (
          <div className="space-y-3 rounded-2xl bg-white/50 p-3.5 ring-1 ring-brand-100">
            <AppPrinterPicker key={p.connection} type={p.connection} />
          </div>
        )}

        {!inApp && p.connection === 'usb' && (
          <div className="space-y-3 rounded-2xl bg-white/50 p-3.5 ring-1 ring-brand-100">
            <Field as="div" label="USB type">
              <Segmented
                size="sm"
                value={p.usbMode}
                onChange={(usbMode) => set({ usbMode, usbName: undefined })}
                options={[
                  { value: 'windows', label: 'Windows printer' },
                  { value: 'webusb', label: 'Direct USB' },
                  { value: 'serial', label: 'COM port' },
                ]}
              />
            </Field>
            {p.usbMode === 'windows' && <WindowsPrinterPicker />}
            {p.usbMode === 'serial' && (
              <Field label="Speed (baud)">
                <select value={p.serialBaud} onChange={(e) => set({ serialBaud: Number(e.target.value) })} className="field h-10">
                  {[9600, 19200, 38400, 57600, 115200].map((b) => (
                    <option key={b} value={b}>
                      {b}
                    </option>
                  ))}
                </select>
              </Field>
            )}
            {p.usbMode !== 'windows' && (
              <div className="flex flex-wrap items-center gap-2">
                <Button
                  size="sm"
                  icon={Cable}
                  disabled={busy === 'connect'}
                  onClick={() => run('connect', () => connectUsbPrinter(p.usbMode), 'Printer connected')}
                >
                  {p.usbName ? 'Change printer' : 'Connect printer'}
                </Button>
                {p.usbName && <Badge tone="good">{p.usbName}</Badge>}
              </div>
            )}
          </div>
        )}

        {p.connection === 'network' && (
          <div className="space-y-3 rounded-2xl bg-white/50 p-3.5 ring-1 ring-brand-100">
            <Field as="div" label="Printer type">
              <Segmented
                size="sm"
                value={p.networkProtocol}
                onChange={(networkProtocol) => set({ networkProtocol, networkPort: networkProtocol === 'epos' ? (p.networkSecure ? 8043 : 8008) : 9100 })}
                options={[
                  { value: 'raw', label: 'Receipt printer' },
                  { value: 'epos', label: 'Epson ePOS' },
                ]}
              />
            </Field>
            <div className="grid grid-cols-[1fr_6.5rem] gap-3">
              <Field label="IP address">
                <input
                  value={p.networkHost}
                  onChange={(e) => set({ networkHost: e.target.value.trim() })}
                  placeholder="192.168.1.50"
                  inputMode="decimal"
                  className="field h-10 font-mono"
                />
              </Field>
              <Field label="Port">
                <input
                  value={p.networkPort}
                  onChange={(e) => set({ networkPort: Number(e.target.value.replace(/\D/g, '')) || 0 })}
                  inputMode="numeric"
                  className="field h-10 font-mono"
                />
              </Field>
            </div>
            {p.networkProtocol === 'raw' && !inApp && <HelperCheck />}
            {p.networkProtocol === 'epos' && (
              <Toggle
                checked={p.networkSecure}
                onChange={(networkSecure) => set({ networkSecure, networkPort: networkSecure ? 8043 : 8008 })}
                label="Secure connection (HTTPS)"
              />
            )}
          </div>
        )}

        <Field as="div" label="Paper size">
          <Segmented
            value={receipt.paperWidth}
            onChange={(paperWidth) => onReceiptChange({ paperWidth })}
            options={[
              { value: '80mm', label: '80 mm' },
              { value: '58mm', label: '58 mm' },
            ]}
          />
        </Field>

        <Toggle checked={receipt.autoPrint} onChange={(autoPrint) => onReceiptChange({ autoPrint })} label="Print receipt automatically after payment" />

        {direct && (
          <div className="space-y-3 border-t border-brand-100/70 pt-4">
            <Toggle checked={p.cashDrawer} onChange={(cashDrawer) => set({ cashDrawer })} label="Cash drawer connected" />
            {p.cashDrawer && (
              <Field as="div" label="Open the drawer for">
                <Segmented
                  size="sm"
                  value={p.drawerOn}
                  onChange={(drawerOn) => set({ drawerOn })}
                  options={[
                    { value: 'cash', label: 'Cash payments' },
                    { value: 'all', label: 'Every sale' },
                  ]}
                />
              </Field>
            )}
            <div className="flex flex-wrap gap-2">
              <Button size="sm" icon={Printer} disabled={busy === 'test'} onClick={() => run('test', () => printTestPage(settings), 'Test page sent')}>
                Print test page
              </Button>
              {p.cashDrawer && (
                <Button size="sm" icon={DoorOpen} disabled={busy === 'drawer'} onClick={() => run('drawer', openCashDrawer, 'Drawer opened')}>
                  Open drawer
                </Button>
              )}
            </div>
          </div>
        )}
      </div>
    </Panel>
  );
};

/* ---------- Cloud sync ---------- */

const syncLabel = (s: SyncStatus) =>
  s.state === 'off'
    ? 'Not connected'
    : s.state === 'syncing'
    ? 'Syncing...'
    : s.state === 'offline'
    ? 'Offline'
    : s.state === 'error'
    ? s.error ?? 'Sync failed'
    : 'Up to date';

export const SyncPanel: React.FC = () => {
  const status = useSyncStatus();
  const [code, setCode] = useState(() => getMeta().code ?? '');
  const saved = getMeta().code ?? '';
  const tone = status.state === 'synced' ? 'good' : status.state === 'error' ? 'bad' : status.state === 'off' ? 'neutral' : 'warn';
  return (
    <Panel title="Cloud Sync">
      <div className="space-y-4">
        <div className="flex flex-wrap items-center gap-2 text-sm">
          <Badge tone={tone}>{syncLabel(status)}</Badge>
          {status.pending > 0 && <Badge tone="warn">{status.pending} waiting to send</Badge>}
          {status.lastSync && <span className="text-xs text-slate-500">Last synced {dateTime(status.lastSync)}</span>}
        </div>
        <Field label="Shop sync code">
          <div className="flex gap-2">
            <input
              value={code}
              onChange={(e) => setCode(e.target.value)}
              type="password"
              autoComplete="off"
              className="field h-10 font-mono"
            />
            <Button variant="primary" onClick={() => connect(code)} disabled={code.trim() === saved}>
              Save
            </Button>
          </div>
        </Field>
        {saved && (
          <Button size="sm" icon={RefreshCw} onClick={syncNow} disabled={status.state === 'syncing'}>
            Sync now
          </Button>
        )}
      </div>
    </Panel>
  );
};

/** Small cloud icon for the top bar: shows when this device is offline or has changes waiting. */
export const SyncBadge: React.FC = () => {
  const s = useSyncStatus();
  if (s.state === 'off') return null;
  const problem = s.state === 'offline' || s.state === 'error';
  const Icon = problem ? CloudOff : s.state === 'syncing' ? RefreshCw : Cloud;
  return (
    <button
      onClick={syncNow}
      title={`${syncLabel(s)}${s.pending ? ` · ${s.pending} waiting to send` : ''}`}
      aria-label={syncLabel(s)}
      className="relative flex size-9 shrink-0 items-center justify-center rounded-2xl bg-white/80 shadow-sm ring-1 ring-brand-100 hover:bg-white"
    >
      <Icon className={cx('size-4', problem ? 'text-amber-600' : 'text-emerald-600', s.state === 'syncing' && 'animate-spin')} />
      {s.pending > 0 && (
        <span className="absolute -top-1 -right-1 flex h-4 min-w-4 items-center justify-center rounded-full bg-amber-500 px-1 text-[9px] font-bold text-white">
          {s.pending}
        </span>
      )}
    </button>
  );
};
