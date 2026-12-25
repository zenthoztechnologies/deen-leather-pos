package com.zenthoz.deenleather;

import android.Manifest;
import android.app.PendingIntent;
import android.bluetooth.BluetoothAdapter;
import android.bluetooth.BluetoothDevice;
import android.bluetooth.BluetoothManager;
import android.bluetooth.BluetoothSocket;
import android.content.BroadcastReceiver;
import android.content.Context;
import android.content.Intent;
import android.content.IntentFilter;
import android.content.pm.PackageManager;
import android.hardware.usb.UsbConstants;
import android.hardware.usb.UsbDevice;
import android.hardware.usb.UsbDeviceConnection;
import android.hardware.usb.UsbEndpoint;
import android.hardware.usb.UsbInterface;
import android.hardware.usb.UsbManager;
import android.os.Build;
import android.util.Base64;
import android.webkit.JavascriptInterface;
import android.webkit.WebView;

import org.json.JSONArray;
import org.json.JSONException;
import org.json.JSONObject;

import java.io.IOException;
import java.io.OutputStream;
import java.net.InetSocketAddress;
import java.net.Socket;
import java.util.UUID;
import java.util.concurrent.CountDownLatch;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import java.util.concurrent.TimeUnit;

/**
 * window.DeenLeatherAndroid: lets the POS send ESC/POS receipts (with paper cut and cash drawer
 * pulse) to receipt printers on USB, Bluetooth or the network (port 9100).
 */
public class PrinterBridge {
    private static final UUID SPP = UUID.fromString("00001101-0000-1000-8000-00805F9B34FB");
    private static final String USB_PERMISSION = "com.zenthoz.deenleather.USB_PERMISSION";
    private static final int BT_PERMISSION_REQUEST = 7;

    private final MainActivity activity;
    private final WebView web;
    // One job at a time, so receipts never interleave on the printer.
    private final ExecutorService jobs = Executors.newSingleThreadExecutor();

    PrinterBridge(MainActivity activity, WebView web) {
        this.activity = activity;
        this.web = web;
    }

    @JavascriptInterface
    public String version() {
        return "1";
    }

    @JavascriptInterface
    public void printPage() {
        activity.printPage();
    }

    /** "unsupported", "denied", "off" or "on". */
    @JavascriptInterface
    @SuppressWarnings("MissingPermission")
    public String bluetoothState() {
        BluetoothAdapter bt = adapter();
        if (bt == null) return "unsupported";
        if (!bluetoothAllowed()) return "denied";
        return bt.isEnabled() ? "on" : "off";
    }

    /** Asks for the Bluetooth permission if needed, then for Bluetooth to be switched on. */
    @JavascriptInterface
    @SuppressWarnings("MissingPermission")
    public void enableBluetooth() {
        if (!bluetoothAllowed()) {
            askBluetooth();
            return;
        }
        activity.runOnUiThread(() -> {
            try {
                activity.startActivity(new Intent(BluetoothAdapter.ACTION_REQUEST_ENABLE));
            } catch (Exception e) {
                openBluetoothSettings();
            }
        });
    }

    /** Android's Bluetooth screen, where a new printer is paired (usual PIN 0000 or 1234). */
    @JavascriptInterface
    public void openBluetoothSettings() {
        activity.runOnUiThread(() -> {
            try {
                activity.startActivity(new Intent(android.provider.Settings.ACTION_BLUETOOTH_SETTINGS));
            } catch (Exception ignored) {
                // No settings screen on this device.
            }
        });
    }

    /** Printers this device can reach: USB printers that are plugged in, and paired Bluetooth devices. */
    @JavascriptInterface
    public String listPrinters() {
        JSONArray list = new JSONArray();
        try {
            UsbManager usb = (UsbManager) activity.getSystemService(Context.USB_SERVICE);
            for (UsbDevice d : usb.getDeviceList().values()) {
                if (findOut(d) == null) continue;
                String name = d.getProductName() != null ? d.getProductName() : "USB printer";
                list.put(new JSONObject().put("type", "usb").put("id", d.getDeviceName()).put("name", name));
            }
            if (bluetoothAllowed()) {
                BluetoothAdapter bt = adapter();
                if (bt != null && bt.isEnabled()) {
                    for (BluetoothDevice d : bt.getBondedDevices()) {
                        String name = d.getName() != null ? d.getName() : d.getAddress();
                        list.put(new JSONObject().put("type", "bluetooth").put("id", d.getAddress()).put("name", name));
                    }
                }
            } else {
                askBluetooth();
            }
        } catch (JSONException | SecurityException ignored) {
            // Return what was found.
        }
        return list.toString();
    }

    /** Sends a job; the page hears back through window.__deenAndroidDone(id, ok, error). */
    @JavascriptInterface
    public void print(String callbackId, String targetJson, String base64) {
        jobs.execute(() -> {
            String error = null;
            try {
                JSONObject t = new JSONObject(targetJson);
                byte[] data = Base64.decode(base64, Base64.DEFAULT);
                switch (t.getString("type")) {
                    case "usb": sendUsb(t.getString("id"), data); break;
                    case "bluetooth": sendBluetooth(t.getString("id"), data); break;
                    case "network": sendNetwork(t.getString("host"), t.optInt("port", 9100), data); break;
                    default: throw new IOException("Unknown printer type");
                }
            } catch (Exception e) {
                error = e.getMessage() != null ? e.getMessage() : "Printer not reachable";
            }
            String result = error == null ? "true, null" : "false, " + JSONObject.quote(error);
            String js = "window.__deenAndroidDone && window.__deenAndroidDone(" + JSONObject.quote(callbackId) + ", " + result + ")";
            web.post(() -> web.evaluateJavascript(js, null));
        });
    }

    /* ---------- Network (port 9100) ---------- */

    private void sendNetwork(String host, int port, byte[] data) throws IOException {
        try (Socket socket = new Socket()) {
            socket.connect(new InetSocketAddress(host, port), 4000);
            OutputStream out = socket.getOutputStream();
            out.write(data);
            out.flush();
            sleep(200);
        } catch (IOException e) {
            throw new IOException("Printer " + host + ":" + port + " not reachable");
        }
    }

    /* ---------- Bluetooth ---------- */

    private BluetoothAdapter adapter() {
        BluetoothManager m = (BluetoothManager) activity.getSystemService(Context.BLUETOOTH_SERVICE);
        return m != null ? m.getAdapter() : null;
    }

    private boolean bluetoothAllowed() {
        return Build.VERSION.SDK_INT < Build.VERSION_CODES.S
            || activity.checkSelfPermission(Manifest.permission.BLUETOOTH_CONNECT) == PackageManager.PERMISSION_GRANTED;
    }

    private void askBluetooth() {
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S) {
            activity.runOnUiThread(() -> activity.requestPermissions(new String[] {Manifest.permission.BLUETOOTH_CONNECT}, BT_PERMISSION_REQUEST));
        }
    }

    /** After the Bluetooth permission prompt, let the page reload its printer list. */
    void onPermissionResult(int requestCode) {
        if (requestCode == BT_PERMISSION_REQUEST) {
            web.post(() -> web.evaluateJavascript("window.dispatchEvent(new Event('deen-printers-changed'))", null));
        }
    }

    @SuppressWarnings("MissingPermission")
    private void sendBluetooth(String address, byte[] data) throws IOException {
        if (!bluetoothAllowed()) {
            askBluetooth();
            throw new IOException("Allow Bluetooth for Deen Leather POS, then try again");
        }
        BluetoothAdapter bt = adapter();
        if (bt == null || !bt.isEnabled()) throw new IOException("Turn on Bluetooth");
        BluetoothDevice device = bt.getRemoteDevice(address);
        bt.cancelDiscovery();
        BluetoothSocket socket = null;
        try {
            try {
                socket = device.createRfcommSocketToServiceRecord(SPP);
                socket.connect();
            } catch (IOException first) {
                if (socket != null) socket.close();
                // Many cheap printers only accept an insecure connection.
                socket = device.createInsecureRfcommSocketToServiceRecord(SPP);
                socket.connect();
            }
            OutputStream out = socket.getOutputStream();
            out.write(data);
            out.flush();
            // Give the printer time to take the data before the link closes.
            sleep(400 + data.length / 20);
        } catch (IOException e) {
            throw new IOException("Bluetooth printer not reachable. Is it on and paired?");
        } finally {
            if (socket != null) socket.close();
        }
    }

    /* ---------- USB ---------- */

    private static UsbEndpoint[] findOut(UsbDevice d) {
        for (int i = 0; i < d.getInterfaceCount(); i++) {
            UsbInterface iface = d.getInterface(i);
            for (int e = 0; e < iface.getEndpointCount(); e++) {
                UsbEndpoint ep = iface.getEndpoint(e);
                if (ep.getType() == UsbConstants.USB_ENDPOINT_XFER_BULK && ep.getDirection() == UsbConstants.USB_DIR_OUT) {
                    return new UsbEndpoint[] {ep};
                }
            }
        }
        return null;
    }

    private static UsbInterface interfaceOf(UsbDevice d, UsbEndpoint ep) {
        for (int i = 0; i < d.getInterfaceCount(); i++) {
            UsbInterface iface = d.getInterface(i);
            for (int e = 0; e < iface.getEndpointCount(); e++) if (iface.getEndpoint(e) == ep) return iface;
        }
        return null;
    }

    private void sendUsb(String deviceName, byte[] data) throws IOException {
        UsbManager usb = (UsbManager) activity.getSystemService(Context.USB_SERVICE);
        UsbDevice device = usb.getDeviceList().get(deviceName);
        if (device == null) {
            // Plugged into a different socket since it was chosen: use the first printer found.
            for (UsbDevice d : usb.getDeviceList().values()) if (findOut(d) != null) { device = d; break; }
        }
        if (device == null) throw new IOException("USB printer not connected");
        if (!usb.hasPermission(device) && !askUsb(usb, device)) throw new IOException("USB printer permission not given");

        UsbEndpoint ep = findOut(device)[0];
        UsbInterface iface = interfaceOf(device, ep);
        UsbDeviceConnection conn = usb.openDevice(device);
        if (conn == null) throw new IOException("Could not open the USB printer");
        try {
            conn.claimInterface(iface, true);
            int chunk = 4096;
            for (int off = 0; off < data.length; off += chunk) {
                int len = Math.min(chunk, data.length - off);
                byte[] part = new byte[len];
                System.arraycopy(data, off, part, 0, len);
                if (conn.bulkTransfer(ep, part, len, 5000) < 0) throw new IOException("USB printer did not take the receipt");
            }
            conn.releaseInterface(iface);
        } finally {
            conn.close();
        }
    }

    /** Shows Android's "allow access to this USB device" prompt and waits for the answer. */
    private boolean askUsb(UsbManager usb, UsbDevice device) {
        CountDownLatch done = new CountDownLatch(1);
        final boolean[] granted = {false};
        BroadcastReceiver receiver = new BroadcastReceiver() {
            @Override
            public void onReceive(Context c, Intent intent) {
                granted[0] = intent.getBooleanExtra(UsbManager.EXTRA_PERMISSION_GRANTED, false);
                done.countDown();
            }
        };
        IntentFilter filter = new IntentFilter(USB_PERMISSION);
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU) {
            activity.registerReceiver(receiver, filter, Context.RECEIVER_NOT_EXPORTED);
        } else {
            activity.registerReceiver(receiver, filter);
        }
        try {
            Intent intent = new Intent(USB_PERMISSION).setPackage(activity.getPackageName());
            PendingIntent pi = PendingIntent.getBroadcast(activity, 0, intent, PendingIntent.FLAG_MUTABLE | PendingIntent.FLAG_UPDATE_CURRENT);
            usb.requestPermission(device, pi);
            done.await(60, TimeUnit.SECONDS);
        } catch (InterruptedException ignored) {
            Thread.currentThread().interrupt();
        } finally {
            activity.unregisterReceiver(receiver);
        }
        return granted[0];
    }

    private static void sleep(long ms) {
        try {
            Thread.sleep(ms);
        } catch (InterruptedException ignored) {
            Thread.currentThread().interrupt();
        }
    }

    void close() {
        jobs.shutdownNow();
    }
}
