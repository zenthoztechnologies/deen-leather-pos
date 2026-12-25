package com.zenthoz.deenleather;

import android.annotation.SuppressLint;
import android.app.Activity;
import android.content.ActivityNotFoundException;
import android.content.Intent;
import android.graphics.Color;
import android.net.ConnectivityManager;
import android.net.NetworkInfo;
import android.net.Uri;
import android.os.Bundle;
import android.print.PrintAttributes;
import android.print.PrintManager;
import android.view.View;
import android.view.WindowManager;
import android.webkit.ValueCallback;
import android.webkit.WebChromeClient;
import android.webkit.WebResourceError;
import android.webkit.WebResourceRequest;
import android.webkit.WebSettings;
import android.webkit.WebView;
import android.webkit.WebViewClient;

/**
 * Deen Leather POS for Android tablets and phones: the web system in a full-screen window,
 * plus a bridge (window.DeenLeatherAndroid) so the till can print to USB, Bluetooth and
 * network receipt printers and open the cash drawer.
 */
public class MainActivity extends Activity {
    static final String HOME = "https://zenpos-rosy.vercel.app/";
    private static final int FILE_CHOOSER = 41;

    private WebView web;
    private PrinterBridge printers;
    private ValueCallback<Uri[]> fileCallback;

    @SuppressLint({"SetJavaScriptEnabled", "AddJavascriptInterface"})
    @Override
    protected void onCreate(Bundle savedInstanceState) {
        super.onCreate(savedInstanceState);
        getWindow().addFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON);

        web = new WebView(this);
        web.setBackgroundColor(Color.parseColor("#FAF6F0"));
        setContentView(web);

        WebSettings s = web.getSettings();
        s.setJavaScriptEnabled(true);
        s.setDomStorageEnabled(true);
        s.setDatabaseEnabled(true);
        s.setMediaPlaybackRequiresUserGesture(false);
        // Epson ePOS printers answer on plain http from inside the https page.
        s.setMixedContentMode(WebSettings.MIXED_CONTENT_ALWAYS_ALLOW);
        // With no internet, open the system from what was saved on this tablet.
        s.setCacheMode(isOnline() ? WebSettings.LOAD_DEFAULT : WebSettings.LOAD_CACHE_ELSE_NETWORK);
        s.setUserAgentString(s.getUserAgentString() + " DeenLeatherPOS/1.0");

        printers = new PrinterBridge(this, web);
        web.addJavascriptInterface(printers, "DeenLeatherAndroid");

        web.setWebViewClient(new WebViewClient() {
            @Override
            public boolean shouldOverrideUrlLoading(WebView view, WebResourceRequest request) {
                Uri uri = request.getUrl();
                // Stay inside the POS; WhatsApp, phone numbers and other sites open in their own apps.
                if (Uri.parse(HOME).getHost().equals(uri.getHost())) return false;
                openExternally(uri);
                return true;
            }

            @Override
            public void onPageFinished(WebView view, String url) {
                view.getSettings().setCacheMode(isOnline() ? WebSettings.LOAD_DEFAULT : WebSettings.LOAD_CACHE_ELSE_NETWORK);
            }

            // The system could not be opened at all (first start without internet): show a retry screen.
            @Override
            public void onReceivedError(WebView view, WebResourceRequest request, WebResourceError error) {
                if (request.isForMainFrame()) showOffline();
            }

            // Android 5 and 6 report load errors here instead (main page only).
            @Override
            @SuppressWarnings("deprecation")
            public void onReceivedError(WebView view, int errorCode, String description, String failingUrl) {
                if (failingUrl != null && failingUrl.startsWith(HOME)) showOffline();
            }
        });

        web.setWebChromeClient(new WebChromeClient() {
            // Product photo uploads.
            @Override
            public boolean onShowFileChooser(WebView view, ValueCallback<Uri[]> callback, FileChooserParams params) {
                if (fileCallback != null) fileCallback.onReceiveValue(null);
                fileCallback = callback;
                try {
                    startActivityForResult(params.createIntent(), FILE_CHOOSER);
                } catch (ActivityNotFoundException e) {
                    fileCallback = null;
                    return false;
                }
                return true;
            }
        });

        if (savedInstanceState != null) web.restoreState(savedInstanceState);
        else web.loadUrl(HOME);
    }

    boolean isOnline() {
        ConnectivityManager cm = (ConnectivityManager) getSystemService(CONNECTIVITY_SERVICE);
        NetworkInfo info = cm != null ? cm.getActiveNetworkInfo() : null;
        return info != null && info.isConnected();
    }

    private void showOffline() {
        String html = "<html><head><meta name='viewport' content='width=device-width,initial-scale=1'></head>"
            + "<body style='margin:0;height:100vh;display:flex;align-items:center;justify-content:center;background:#faf6f0;font-family:sans-serif;color:#231d17;text-align:center'>"
            + "<div><div style='font-size:22px;font-weight:700'>Deen Leather POS</div>"
            + "<p style='color:#6b625a'>No internet connection.</p>"
            + "<button onclick=\"location.href='" + HOME + "'\" style='margin-top:8px;padding:12px 28px;border:0;border-radius:14px;background:#b4450e;color:#fff;font-size:16px;font-weight:600'>Try again</button>"
            + "</div></body></html>";
        web.loadDataWithBaseURL(HOME, html, "text/html", "utf-8", HOME);
    }

    /** window.print() inside the app: hand the page to Android's printing (PDF or any installed printer service). */
    void printPage() {
        runOnUiThread(() -> {
            PrintManager pm = (PrintManager) getSystemService(PRINT_SERVICE);
            String name = "Deen Leather";
            pm.print(name, web.createPrintDocumentAdapter(name), new PrintAttributes.Builder().build());
        });
    }

    private void openExternally(Uri uri) {
        try {
            startActivity(new Intent(Intent.ACTION_VIEW, uri));
        } catch (ActivityNotFoundException ignored) {
            // Nothing installed that can open it.
        }
    }

    @Override
    protected void onActivityResult(int requestCode, int resultCode, Intent data) {
        if (requestCode == FILE_CHOOSER && fileCallback != null) {
            fileCallback.onReceiveValue(WebChromeClient.FileChooserParams.parseResult(resultCode, data));
            fileCallback = null;
            return;
        }
        super.onActivityResult(requestCode, resultCode, data);
    }

    @Override
    public void onRequestPermissionsResult(int requestCode, String[] permissions, int[] grantResults) {
        printers.onPermissionResult(requestCode);
    }

    @Override
    protected void onSaveInstanceState(Bundle outState) {
        super.onSaveInstanceState(outState);
        web.saveState(outState);
    }

    @Override
    public void onBackPressed() {
        // Close an open window in the POS first (it listens for Escape), then go back, then leave.
        web.evaluateJavascript(
            "(function(){var d=document.querySelectorAll('[role=dialog]');if(d.length){document.dispatchEvent(new KeyboardEvent('keydown',{key:'Escape'}));window.dispatchEvent(new KeyboardEvent('keydown',{key:'Escape'}));return true}return false})()",
            handled -> {
                if ("true".equals(handled)) return;
                if (web.canGoBack()) web.goBack();
                else MainActivity.super.onBackPressed();
            });
    }

    @Override
    protected void onDestroy() {
        printers.close();
        web.destroy();
        super.onDestroy();
    }

    @Override
    public void onWindowFocusChanged(boolean hasFocus) {
        super.onWindowFocusChanged(hasFocus);
        if (hasFocus) web.setSystemUiVisibility(View.SYSTEM_UI_FLAG_LAYOUT_STABLE);
    }
}
