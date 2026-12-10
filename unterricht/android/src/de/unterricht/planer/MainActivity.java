package de.unterricht.planer;

import android.app.Activity;
import android.content.Intent;
import android.net.Uri;
import android.os.Bundle;
import android.util.Base64;
import android.webkit.JavascriptInterface;
import android.webkit.ValueCallback;
import android.webkit.WebChromeClient;
import android.webkit.WebResourceRequest;
import android.webkit.WebResourceResponse;
import android.webkit.WebSettings;
import android.webkit.WebView;
import android.webkit.WebViewClient;
import android.content.SharedPreferences;
import android.database.Cursor;
import android.provider.OpenableColumns;
import java.io.ByteArrayOutputStream;
import java.io.InputStream;
import java.io.OutputStream;
import java.util.HashMap;
import java.util.Map;

/** Hülle für die Offline-Web-App: Datei öffnen, Datei speichern (Speicherort wählen), Zurück-Taste.
 *  Die App-Dateien (assets/) werden unter https://app.local/ ausgeliefert, damit die Texterkennung
 *  (Web Worker + WebAssembly) wie auf einer normalen Website läuft. Es gibt keinen Netzzugriff. */
public class MainActivity extends Activity {
    private static final int REQ_OPEN = 1, REQ_SAVE = 2, REQ_STORE = 3;
    private static final String HOST = "app.local";
    private WebView web;
    private ValueCallback<Uri[]> fileCallback;
    private byte[] pendingBytes;
    private String pendingName;

    @Override
    protected void onCreate(Bundle state) {
        super.onCreate(state);
        web = new WebView(this);
        WebSettings s = web.getSettings();
        s.setJavaScriptEnabled(true);
        s.setDomStorageEnabled(true);
        s.setAllowFileAccess(true);
        web.setWebViewClient(new WebViewClient() {
            @Override
            public WebResourceResponse shouldInterceptRequest(WebView v, WebResourceRequest req) {
                Uri u = req.getUrl();
                if (!HOST.equals(u.getHost())) return null;
                String path = u.getPath();
                if (path == null || path.equals("/")) path = "/index.html";
                try {
                    InputStream in = getAssets().open(path.substring(1));
                    Map<String, String> h = new HashMap<>();
                    h.put("Cache-Control", "no-cache");
                    return new WebResourceResponse(mime(path), null, 200, "OK", h, in);
                } catch (Exception e) {
                    return new WebResourceResponse("text/plain", "utf-8", 404, "Not Found", new HashMap<String, String>(), null);
                }
            }
        });
        web.setWebChromeClient(new WebChromeClient() {
            @Override
            public boolean onShowFileChooser(WebView v, ValueCallback<Uri[]> cb, FileChooserParams p) {
                if (fileCallback != null) fileCallback.onReceiveValue(null);
                fileCallback = cb;
                Intent i = new Intent(Intent.ACTION_OPEN_DOCUMENT);
                i.addCategory(Intent.CATEGORY_OPENABLE);
                i.setType("*/*");
                try { startActivityForResult(i, REQ_OPEN); } catch (Exception e) { fileCallback = null; return false; }
                return true;
            }
        });
        web.addJavascriptInterface(new Bridge(), "AndroidBridge");
        setContentView(web);
        if (state != null) web.restoreState(state);
        else web.loadUrl("https://" + HOST + "/index.html");
    }

    @Override
    protected void onSaveInstanceState(Bundle out) { super.onSaveInstanceState(out); web.saveState(out); }

    // ---------- Speicherdatei (dauerhaft freigegebene Datei, z. B. in OneDrive) ----------
    private SharedPreferences prefs() { return getSharedPreferences("speicherdatei", MODE_PRIVATE); }
    private Uri storeUri() { String u = prefs().getString("uri", null); return u == null ? null : Uri.parse(u); }

    class Bridge {
        @JavascriptInterface
        public void storagePick(final boolean create, final String name) {
            runOnUiThread(new Runnable() { public void run() {
                Intent i = new Intent(create ? Intent.ACTION_CREATE_DOCUMENT : Intent.ACTION_OPEN_DOCUMENT);
                i.addCategory(Intent.CATEGORY_OPENABLE);
                i.setType(create ? "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet" : "*/*");
                if (create) i.putExtra(Intent.EXTRA_TITLE, name);
                i.addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION | Intent.FLAG_GRANT_WRITE_URI_PERMISSION | Intent.FLAG_GRANT_PERSISTABLE_URI_PERMISSION);
                try { startActivityForResult(i, REQ_STORE); } catch (Exception e) { web.evaluateJavascript("window.uplanerStoragePicked && window.uplanerStoragePicked(false, '')", null); }
            }});
        }
        @JavascriptInterface
        public String storageName() { return prefs().getString("name", ""); }
        @JavascriptInterface
        public String storageRead() {
            Uri u = storeUri(); if (u == null) return "";
            try (InputStream in = getContentResolver().openInputStream(u)) {
                ByteArrayOutputStream bo = new ByteArrayOutputStream(); byte[] buf = new byte[65536]; int n;
                while ((n = in.read(buf)) > 0) bo.write(buf, 0, n);
                return Base64.encodeToString(bo.toByteArray(), Base64.NO_WRAP);
            } catch (Exception e) { return null; }
        }
        @JavascriptInterface
        public boolean storageWrite(String base64) {
            Uri u = storeUri(); if (u == null) return false;
            byte[] b = Base64.decode(base64, Base64.DEFAULT);
            for (String mode : new String[]{"wt", "w"}) {
                try (OutputStream os = getContentResolver().openOutputStream(u, mode)) { os.write(b); return true; } catch (Exception e) { /* nächster Modus */ }
            }
            return false;
        }
        @JavascriptInterface
        public void storageForget() {
            Uri u = storeUri();
            if (u != null) try { getContentResolver().releasePersistableUriPermission(u, Intent.FLAG_GRANT_READ_URI_PERMISSION | Intent.FLAG_GRANT_WRITE_URI_PERMISSION); } catch (Exception e) { /* egal */ }
            prefs().edit().clear().apply();
        }

        @JavascriptInterface
        public void openUrl(final String url) {
            runOnUiThread(new Runnable() { public void run() {
                try {
                    Uri u = Uri.parse(url);
                    String sc = u.getScheme();
                    if ("http".equals(sc) || "https".equals(sc)) startActivity(new Intent(Intent.ACTION_VIEW, u));
                } catch (Exception e) { /* kein Programm zum Öffnen */ }
            }});
        }

        @JavascriptInterface
        public void saveFile(final String base64, final String name, final String mime) {
            runOnUiThread(new Runnable() { public void run() {
                pendingBytes = Base64.decode(base64, Base64.DEFAULT);
                pendingName = name;
                Intent i = new Intent(Intent.ACTION_CREATE_DOCUMENT);
                i.addCategory(Intent.CATEGORY_OPENABLE);
                i.setType(mime);
                i.putExtra(Intent.EXTRA_TITLE, name);
                startActivityForResult(i, REQ_SAVE);
            }});
        }
    }

    @Override
    protected void onActivityResult(int req, int res, Intent data) {
        if (req == REQ_OPEN) {
            if (fileCallback != null) {
                Uri u = (res == RESULT_OK && data != null) ? data.getData() : null;
                fileCallback.onReceiveValue(u != null ? new Uri[]{u} : null);
                fileCallback = null;
            }
        } else if (req == REQ_SAVE) {
            boolean ok = false;
            if (res == RESULT_OK && data != null && data.getData() != null && pendingBytes != null) {
                try (OutputStream os = getContentResolver().openOutputStream(data.getData(), "wt")) {
                    os.write(pendingBytes); ok = true;
                } catch (Exception e) { ok = false; }
            }
            pendingBytes = null;
            web.evaluateJavascript("window.uplanerSaved && window.uplanerSaved(" + ok + ", " + quote(pendingName) + ")", null);
        } else if (req == REQ_STORE) {
            boolean ok = false; String name = "";
            if (res == RESULT_OK && data != null && data.getData() != null) {
                Uri u = data.getData();
                try { getContentResolver().takePersistableUriPermission(u, Intent.FLAG_GRANT_READ_URI_PERMISSION | Intent.FLAG_GRANT_WRITE_URI_PERMISSION); } catch (Exception e) {
                    try { getContentResolver().takePersistableUriPermission(u, Intent.FLAG_GRANT_READ_URI_PERMISSION); } catch (Exception e2) { /* nur für diese Sitzung */ }
                }
                try (Cursor c = getContentResolver().query(u, new String[]{OpenableColumns.DISPLAY_NAME}, null, null, null)) {
                    if (c != null && c.moveToFirst()) name = c.getString(0);
                } catch (Exception e) { /* Name unbekannt */ }
                if (name == null || name.isEmpty()) name = "Speicherdatei.xlsx";
                prefs().edit().putString("uri", u.toString()).putString("name", name).apply();
                ok = true;
            }
            web.evaluateJavascript("window.uplanerStoragePicked && window.uplanerStoragePicked(" + ok + ", " + quote(name) + ")", null);
        } else super.onActivityResult(req, res, data);
    }

    private static String mime(String p) {
        if (p.endsWith(".html")) return "text/html";
        if (p.endsWith(".js")) return "application/javascript";
        if (p.endsWith(".wasm")) return "application/wasm";
        if (p.endsWith(".svg")) return "image/svg+xml";
        if (p.endsWith(".webmanifest") || p.endsWith(".json")) return "application/json";
        return "application/octet-stream";
    }

    private static String quote(String s) { return "'" + (s == null ? "" : s.replace("\\", "\\\\").replace("'", "\\'")) + "'"; }

    @Override
    public void onBackPressed() {
        web.evaluateJavascript("window.uplanerBack ? window.uplanerBack() : false", new ValueCallback<String>() {
            public void onReceiveValue(String handled) {
                if (!"true".equals(handled)) MainActivity.super.onBackPressed();
            }
        });
    }
}
