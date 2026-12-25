import type { Order, Outlet, Product, Settings } from '../types/pos';
import { getEffectiveUnitPrice, lineNet } from './totals';
import { dateTime } from './format';
import { androidApp, getDevice, setDevice, type DevicePrefs } from './device';

/*
 * Direct printing to a receipt printer (USB or network) using ESC/POS commands,
 * plus the pulse that opens a cash drawer plugged into the printer.
 * "browser" connection keeps using the normal print dialog.
 *
 * Browsers cannot open a raw connection to port 9100 or use a printer that has a Windows driver,
 * so those jobs go through the Deen Leather print helper running on the same computer.
 */

const HELPER = 'http://127.0.0.1:9123';
export const HELPER_DOWNLOAD = '/downloads/DeenLeatherPrintHelper.zip';

const ESC = 0x1b;
const GS = 0x1d;
const FS = 0x1c;
const CMD = {
  // Reset, leave Chinese character mode (default on many POS-80 printers), standard code page, left aligned.
  // Centring is done with spaces: a printer set up for 80 mm would centre on 80 mm even with a 58 mm roll.
  init: [ESC, 0x40, FS, 0x2e, ESC, 0x74, 0, ESC, 0x61, 0],
  boldOn: [ESC, 0x45, 1],
  boldOff: [ESC, 0x45, 0],
  big: [GS, 0x21, 0x11],
  normal: [GS, 0x21, 0],
  // Feed past the cutter, then cut.
  cut: [ESC, 0x64, 4, GS, 0x56, 0x42, 0],
  drawer: [ESC, 0x70, 0, 0x19, 0xfa],
};

const money = (n: number) => n.toLocaleString('en-LK', { minimumFractionDigits: 2, maximumFractionDigits: 2 });

/** Receipt printers use a basic code page, so keep text to plain ASCII. */
const ascii = (s: string) =>
  s
    .replace(/[‐-―−]/g, '-')
    .replace(/[‘’]/g, "'")
    .replace(/[“”]/g, '"')
    .replace(/[·•]/g, '*')
    .normalize('NFKD')
    .replace(/[^\x20-\x7e\n]/g, '');

interface Job {
  bytes: Uint8Array;
  text: string;
  cut: boolean;
  drawer: boolean;
}

class Doc {
  private bytes: number[] = [];
  private plain = '';
  private drawer = false;
  private didCut = false;
  constructor(readonly width: number) {
    this.raw(CMD.init);
  }
  raw(b: number[]) {
    this.bytes.push(...b);
    return this;
  }
  text(s: string) {
    const t = ascii(s);
    this.plain += t;
    for (const ch of t) this.bytes.push(ch.charCodeAt(0));
    return this;
  }
  line(s = '') {
    return this.text(s + '\n');
  }
  /** Splits text into lines of at most `cols` characters, breaking at spaces (and inside words that are too long). */
  private fit(s: string, cols: number) {
    const out: string[] = [];
    let cur = '';
    for (let w of ascii(s).split(/\s+/).filter(Boolean)) {
      while (w.length > cols) {
        if (cur) out.push(cur);
        out.push(w.slice(0, cols));
        w = w.slice(cols);
        cur = '';
      }
      if ((cur ? cur.length + 1 : 0) + w.length > cols) {
        out.push(cur);
        cur = w;
      } else cur = cur ? `${cur} ${w}` : w;
    }
    if (cur) out.push(cur);
    return out;
  }
  wrap(s: string) {
    for (const l of this.fit(s, this.width)) this.line(l);
    return this;
  }
  /** Centred within the paper width. `scale` is 2 for double-width text, which takes two columns per letter. */
  center(s: string, scale = 1) {
    const cols = Math.floor(this.width / scale);
    for (const l of this.fit(s, cols)) this.line(' '.repeat(Math.floor((cols - l.length) / 2)) + l);
    return this;
  }
  pair(l: string, r: string) {
    const left = ascii(l);
    const right = ascii(r);
    const space = this.width - left.length - right.length;
    return space >= 1 ? this.line(left + ' '.repeat(space) + right) : this.line(left).line(right.padStart(this.width));
  }
  rule() {
    return this.line('-'.repeat(this.width));
  }
  cut() {
    this.didCut = true;
    return this.raw(CMD.cut);
  }
  openDrawer() {
    this.drawer = true;
    return this.raw(CMD.drawer);
  }
  build(): Job {
    return { bytes: new Uint8Array(this.bytes), text: this.plain, cut: this.didCut, drawer: this.drawer };
  }
}

export interface ReceiptContext {
  outlet: Outlet;
  settings: Settings;
  products: Product[];
  hideNames?: boolean;
}

const methodLabel: Record<Order['method'], string> = {
  cash: 'Cash',
  card: 'Card',
  bank_transfer: 'Bank Transfer',
  cheque: 'Cheque',
  credit: 'Store Credit',
  split: 'Split Payment',
};

export const buildReceipt = (order: Order, ctx: ReceiptContext, openDrawer: boolean) => {
  const { outlet, settings, products, hideNames } = ctx;
  const d = new Doc(settings.paperWidth === '58mm' ? 32 : 48);

  d.raw(CMD.big).raw(CMD.boldOn).center(settings.businessName, 2).raw(CMD.normal).raw(CMD.boldOff);
  d.center(outlet.shortName).center(`Address: ${outlet.address}`).center(`Tel: ${outlet.phone}`);
  d.rule();
  d.pair('Invoice:', order.invoiceNo).pair('Date:', dateTime(order.createdAt)).pair('Cashier:', order.cashierName);
  if (order.customerName) d.pair('Customer:', order.customerName);
  if (order.status === 'pending') d.raw(CMD.boldOn).center('*** NOT PAID YET ***').raw(CMD.boldOff);
  d.rule();

  for (const l of order.lines) {
    const name = hideNames ? `SKU: ${products.find((p) => p.id === l.productId)?.barcode ?? l.productId}` : l.name;
    d.raw(CMD.boldOn).wrap(name).raw(CMD.boldOff);
    d.pair(`  ${l.displayQtyString} @ ${money(getEffectiveUnitPrice(l))}`, money(lineNet(l)));
  }
  d.rule();
  d.pair('Subtotal:', money(order.subtotal));
  if (order.discount > 0) d.pair('Discount:', `-${money(order.discount)}`);
  if (order.tax > 0) d.pair('VAT:', money(order.tax));
  d.raw(CMD.boldOn).pair('TOTAL:', `LKR ${money(order.total)}`).raw(CMD.boldOff);
  d.rule();
  d.pair('Payment:', methodLabel[order.method]);
  if (order.paid.cash > 0) d.pair('Cash Tendered:', money(order.tendered));
  if (order.paid.card > 0) d.pair(`Card (${order.cardType || 'Slip'}):`, money(order.paid.card));
  if ((order.paid.bankTransfer ?? 0) > 0) d.pair('Bank Transfer:', money(order.paid.bankTransfer ?? 0));
  if ((order.paid.cheque ?? 0) > 0) d.pair(`Cheque${order.chequeNo ? ` #${order.chequeNo}` : ''}:`, money(order.paid.cheque ?? 0));
  if (order.paid.credit > 0) d.pair('On Store Credit:', money(order.paid.credit));
  if (order.change > 0) d.raw(CMD.boldOn).pair('Change Given:', money(order.change)).raw(CMD.boldOff);
  if (order.note) d.rule().wrap(`Note: ${order.note}`);
  d.rule().center(settings.receiptFooter);
  d.cut();
  if (openDrawer) d.openDrawer();
  return d.build();
};

const buildTestPage = (settings: Settings) => {
  const d = new Doc(settings.paperWidth === '58mm' ? 32 : 48);
  d.raw(CMD.boldOn).center(settings.businessName).raw(CMD.boldOff).center('Printer test').center(dateTime(new Date().toISOString()));
  d.rule().pair('Left', 'Right').pair('Paper', settings.paperWidth).rule().cut();
  return d.build();
};

/* ---------- Transports ---------- */

// WebUSB and Web Serial are Chromium-only and not in the default TypeScript DOM types.
type Nav = Navigator & { usb?: any; serial?: any };
const nav = () => navigator as Nav;

export const usbSupported = () => !!nav().usb;
export const serialSupported = () => !!nav().serial;

const findOutEndpoint = (device: any) => {
  for (const iface of device.configuration?.interfaces ?? []) {
    for (const alt of iface.alternates) {
      const ep = alt.endpoints.find((e: any) => e.direction === 'out' && e.type === 'bulk');
      if (ep) return { iface: iface.interfaceNumber, endpoint: ep.endpointNumber };
    }
  }
  return null;
};

const sendWebUsb = async (data: Uint8Array) => {
  const devices: any[] = await nav().usb.getDevices();
  const device = devices[0];
  if (!device) throw new Error('Connect the USB printer in Settings first');
  if (!device.opened) await device.open();
  if (!device.configuration) await device.selectConfiguration(1);
  const target = findOutEndpoint(device);
  if (!target) throw new Error('This USB device is not a receipt printer');
  try {
    await device.claimInterface(target.iface);
  } catch {
    // Already claimed by this page.
  }
  await device.transferOut(target.endpoint, data);
};

const sendSerial = async (data: Uint8Array, baud: number) => {
  const ports: any[] = await nav().serial.getPorts();
  const port = ports[0];
  if (!port) throw new Error('Connect the USB printer in Settings first');
  if (!port.writable) await port.open({ baudRate: baud });
  const writer = port.writable.getWriter();
  try {
    await writer.write(data);
  } finally {
    writer.releaseLock();
  }
};

const xmlEscape = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');

/** Epson ePOS-Print: the network printer accepts a small XML job over HTTP(S). */
const sendEpos = async (job: Job, p: DevicePrefs) => {
  // The same receipt as plain text plus cut and drawer pulse, which every ePOS printer understands.
  const body =
    `<s:Envelope xmlns:s="http://schemas.xmlsoap.org/soap/envelope/"><s:Body>` +
    `<epos-print xmlns="http://www.epson-pos.com/schemas/2011/03/epos-print">` +
    (job.text ? `<text>${xmlEscape(job.text).replace(/\n/g, '&#10;')}</text>` : '') +
    (job.cut ? `<cut type="feed"/>` : '') +
    (job.drawer ? `<pulse drawer="drawer_1" time="pulse_100"/>` : '') +
    `</epos-print></s:Body></s:Envelope>`;
  const url = `${p.networkSecure ? 'https' : 'http'}://${p.networkHost}:${p.networkPort}/cgi-bin/epos/service.cgi?devid=local_printer&timeout=10000`;
  const res = await fetch(url, { method: 'POST', headers: { 'Content-Type': 'text/xml; charset=utf-8' }, body });
  if (!res.ok) throw new Error(`Printer replied ${res.status}`);
  const reply = await res.text();
  if (/success="false"/.test(reply)) throw new Error('Printer could not print');
};

const helperFetch = async (path: string, init?: RequestInit) => {
  let res: Response;
  try {
    res = await fetch(`${HELPER}${path}`, { ...init, signal: AbortSignal.timeout(15000) });
  } catch {
    throw new Error('Print helper is not running on this computer');
  }
  const reply = (await res.json().catch(() => ({}))) as { ok?: boolean; error?: string; printers?: string[] };
  if (!res.ok || !reply.ok) throw new Error(reply.error || 'Printer not reachable');
  return reply;
};

/** Printers installed in Windows, as seen by the print helper. */
export const listHelperPrinters = async () => (await helperFetch('/status')).printers ?? [];

const sendHelper = (job: Job, target: Record<string, string>) =>
  helperFetch(`/print?${new URLSearchParams(target)}`, { method: 'POST', body: job.bytes as BodyInit });

/* ---------- Android app ---------- */

export interface AppPrinter {
  type: 'usb' | 'bluetooth';
  id: string;
  name: string;
}

/** USB printers plugged into the tablet and paired Bluetooth printers. */
export const listAppPrinters = (): AppPrinter[] => {
  try {
    return JSON.parse(androidApp()?.listPrinters() ?? '[]') as AppPrinter[];
  } catch {
    return [];
  }
};

const pending = new Map<string, { resolve: () => void; reject: (e: Error) => void }>();
let seq = 0;

const sendAndroid = (job: Job, target: Record<string, unknown>) =>
  new Promise<void>((resolve, reject) => {
    const app = androidApp()!;
    const id = `job-${Date.now()}-${seq++}`;
    pending.set(id, { resolve, reject });
    (window as unknown as { __deenAndroidDone: (id: string, ok: boolean, error: string | null) => void }).__deenAndroidDone = (jobId, ok, error) => {
      const p = pending.get(jobId);
      if (!p) return;
      pending.delete(jobId);
      if (ok) p.resolve();
      else p.reject(new Error(error || 'Printer not reachable'));
    };
    let binary = '';
    job.bytes.forEach((b) => (binary += String.fromCharCode(b)));
    app.print(id, JSON.stringify(target), btoa(binary));
  });

const send = async (job: Job, p: DevicePrefs = getDevice()) => {
  if (androidApp() && (p.connection === 'usb' || p.connection === 'bluetooth')) {
    if (!p.appPrinterId) throw new Error('Choose the printer in Settings');
    return sendAndroid(job, { type: p.connection, id: p.appPrinterId });
  }
  if (androidApp() && p.connection === 'network' && p.networkProtocol === 'raw') {
    if (!p.networkHost.trim()) throw new Error('Enter the printer address in Settings');
    return sendAndroid(job, { type: 'network', host: p.networkHost.trim(), port: p.networkPort || 9100 });
  }
  if (p.connection === 'usb') {
    if (p.usbMode === 'serial') return sendSerial(job.bytes, p.serialBaud);
    if (p.usbMode === 'webusb') return sendWebUsb(job.bytes);
    if (!p.printerName) throw new Error('Choose the printer in Settings');
    return sendHelper(job, { printer: p.printerName });
  }
  if (p.connection === 'network') {
    if (!p.networkHost.trim()) throw new Error('Enter the printer address in Settings');
    if (p.networkProtocol === 'epos') return sendEpos(job, p);
    return sendHelper(job, { host: p.networkHost.trim(), port: String(p.networkPort || 9100) });
  }
  throw new Error('No direct printer set up');
};

/** Asks the browser for permission to use a USB printer (must be called from a click). */
export const connectUsbPrinter = async (mode: DevicePrefs['usbMode']) => {
  if (mode === 'serial') {
    if (!serialSupported()) throw new Error('This browser cannot use COM ports. Use Chrome or Edge.');
    const port = await nav().serial.requestPort();
    const info = port.getInfo?.() ?? {};
    setDevice({ usbName: info.usbProductId ? `COM device ${info.usbVendorId?.toString(16)}:${info.usbProductId.toString(16)}` : 'COM port printer' });
    return;
  }
  if (!usbSupported()) throw new Error('This browser cannot use USB printers. Use Chrome or Edge.');
  const device = await nav().usb.requestDevice({ filters: [] });
  setDevice({ usbName: device.productName || device.manufacturerName || 'USB printer' });
};

export const directPrinting = (p: DevicePrefs = getDevice()) => p.connection !== 'browser';

/** Whether this sale should pop the drawer, given the device's drawer settings. */
export const shouldOpenDrawer = (order: Order, p: DevicePrefs = getDevice()) =>
  directPrinting(p) && p.cashDrawer && order.status !== 'pending' && (p.drawerOn === 'all' || (order.paid.cash || 0) > 0);

export const printReceiptDirect = (order: Order, ctx: ReceiptContext, openDrawer = false) => send(buildReceipt(order, ctx, openDrawer));

export const openCashDrawer = () => send(new Doc(48).openDrawer().build());

export const printTestPage = (settings: Settings) => send(buildTestPage(settings));
