import { useSyncExternalStore } from 'react';

/**
 * Preferences that belong to one computer or phone rather than to the business:
 * light or dark look, keyboard shortcuts, and which printer and cash drawer are attached.
 */

export type ThemePref = 'light' | 'dark' | 'system';
export type DeviceRole = 'counter' | 'owner';
export type PrinterConnection = 'browser' | 'usb' | 'bluetooth' | 'network';
export type UsbMode = 'windows' | 'webusb' | 'serial';
export type NetworkProtocol = 'epos' | 'raw';

export interface DevicePrefs {
  theme: ThemePref;
  shortcuts: boolean;
  role: DeviceRole;
  connection: PrinterConnection;
  usbMode: UsbMode;
  usbName?: string;
  /** Windows printer used through the print helper. */
  printerName?: string;
  /** USB or Bluetooth printer chosen in the Android app. */
  appPrinterId?: string;
  appPrinterName?: string;
  serialBaud: number;
  networkProtocol: NetworkProtocol;
  networkHost: string;
  networkPort: number;
  networkSecure: boolean;
  cashDrawer: boolean;
  drawerOn: 'cash' | 'all';
}

const KEY = 'deenleather.device';

export const DEFAULT_DEVICE: DevicePrefs = {
  theme: 'light',
  shortcuts: true,
  role: 'counter',
  connection: 'browser',
  usbMode: 'windows',
  serialBaud: 9600,
  networkProtocol: 'raw',
  networkHost: '',
  networkPort: 9100,
  networkSecure: true,
  cashDrawer: false,
  drawerOn: 'cash',
};

const read = (): DevicePrefs => {
  try {
    const raw = localStorage.getItem(KEY);
    if (raw) return { ...DEFAULT_DEVICE, ...(JSON.parse(raw) as Partial<DevicePrefs>) };
  } catch {
    // Blocked storage: use defaults for this visit.
  }
  return DEFAULT_DEVICE;
};

let current = read();
const listeners = new Set<() => void>();

const prefersDark = () => typeof window !== 'undefined' && window.matchMedia?.('(prefers-color-scheme: dark)').matches;

export const isDark = (p: DevicePrefs = current) => p.theme === 'dark' || (p.theme === 'system' && prefersDark());

const applyTheme = () => {
  const root = document.documentElement;
  const dark = isDark();
  root.classList.toggle('dark', dark);
  root.style.colorScheme = dark ? 'dark' : 'light';
  document.querySelector('meta[name="theme-color"]')?.setAttribute('content', dark ? '#171310' : '#faf6f0');
};

export const getDevice = () => current;

export const setDevice = (patch: Partial<DevicePrefs>) => {
  current = { ...current, ...patch };
  try {
    localStorage.setItem(KEY, JSON.stringify(current));
  } catch {
    // ignore
  }
  applyTheme();
  listeners.forEach((l) => l());
};

const subscribe = (l: () => void) => {
  listeners.add(l);
  return () => listeners.delete(l);
};

export const useDevice = () => useSyncExternalStore(subscribe, getDevice, getDevice);

/** The Deen Leather POS Android app exposes this bridge to the page. */
export interface AndroidBridge {
  version(): string;
  printPage(): void;
  listPrinters(): string;
  print(callbackId: string, targetJson: string, base64: string): void;
  bluetoothState?(): 'unsupported' | 'denied' | 'off' | 'on';
  enableBluetooth?(): void;
  openBluetoothSettings?(): void;
}
export const androidApp = (): AndroidBridge | undefined =>
  typeof window !== 'undefined' ? (window as unknown as { DeenLeatherAndroid?: AndroidBridge }).DeenLeatherAndroid : undefined;

// Apply the saved look before React paints, and follow the OS when set to "system".
if (typeof window !== 'undefined') {
  // Android's web view has no print dialog of its own; the app hands the page to Android printing.
  const app = androidApp();
  if (app) window.print = () => app.printPage();

  applyTheme();
  window.matchMedia?.('(prefers-color-scheme: dark)').addEventListener?.('change', () => {
    if (current.theme === 'system') {
      applyTheme();
      listeners.forEach((l) => l());
    }
  });
  // Another tab changed this device's preferences.
  window.addEventListener('storage', (e) => {
    if (e.key !== KEY) return;
    current = read();
    applyTheme();
    listeners.forEach((l) => l());
  });
}
