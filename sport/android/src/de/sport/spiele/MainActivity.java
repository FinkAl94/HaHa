package de.sport.spiele;

import android.app.Activity;
import android.content.ClipData;
import android.content.Intent;
import android.content.SharedPreferences;
import android.database.Cursor;
import android.net.Uri;
import android.os.Bundle;
import android.provider.MediaStore;
import android.provider.OpenableColumns;
import android.util.Base64;
import android.webkit.JavascriptInterface;
import android.webkit.ValueCallback;
import android.webkit.WebChromeClient;
import android.webkit.WebResourceRequest;
import android.webkit.WebResourceResponse;
import android.webkit.WebSettings;
import android.webkit.WebView;
import android.webkit.WebViewClient;
import java.io.ByteArrayOutputStream;
import java.io.File;
import java.io.InputStream;
import java.io.OutputStream;
import java.util.ArrayList;
import java.util.HashMap;
import org.json.JSONArray;
import org.json.JSONObject;
import java.util.Map;

/** Hülle für die Spielesammlung: App-Dateien unter https://app.local/, zwei dauerhaft freigegebene
 *  Speicherdateien (Daten, Bilder; z. B. auf Google Drive), Datei-Auswahl, Kamera, Speichern, Zurück-Taste. */
public class MainActivity extends Activity {
    private static final int REQ_OPEN = 1, REQ_SAVE = 2, REQ_STORE = 3, REQ_CAM = 4;
    private static final String HOST = "app.local";
    private WebView web;
    private ValueCallback<Uri[]> fileCallback;
    private Uri camUri;
    private byte[] pendingBytes;
    private String pendingName, pendingSlot;
    private final ArrayList<JSONObject> shared = new ArrayList<>();

    @Override
    protected void onCreate(Bundle state) {
        super.onCreate(state);
        web = new WebView(this);
        WebSettings s = web.getSettings();
        s.setJavaScriptEnabled(true);
        s.setDomStorageEnabled(true);
        s.setAllowFileAccess(false);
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
                if (p.isCaptureEnabled()) {
                    camUri = Uri.parse("content://" + CamProvider.AUTH + "/foto-" + System.currentTimeMillis() + ".jpg");
                    Intent c = new Intent(MediaStore.ACTION_IMAGE_CAPTURE);
                    c.putExtra(MediaStore.EXTRA_OUTPUT, camUri);
                    c.setClipData(ClipData.newRawUri("", camUri));
                    c.addFlags(Intent.FLAG_GRANT_WRITE_URI_PERMISSION | Intent.FLAG_GRANT_READ_URI_PERMISSION);
                    try { startActivityForResult(c, REQ_CAM); return true; } catch (Exception e) { /* keine Kamera-App: normale Auswahl */ }
                }
                Intent i = new Intent(Intent.ACTION_OPEN_DOCUMENT);
                i.addCategory(Intent.CATEGORY_OPENABLE);
                i.setType("*/*");
                if (p.getMode() == FileChooserParams.MODE_OPEN_MULTIPLE) i.putExtra(Intent.EXTRA_ALLOW_MULTIPLE, true);
                try { startActivityForResult(i, REQ_OPEN); } catch (Exception e) { fileCallback = null; return false; }
                return true;
            }
        });
        web.addJavascriptInterface(new Bridge(), "AndroidBridge");
        setContentView(web);
        if (state != null) web.restoreState(state);
        else web.loadUrl("https://" + HOST + "/index.html");
        handleShare(getIntent());
    }

    @Override
    protected void onNewIntent(Intent intent) { super.onNewIntent(intent); setIntent(intent); handleShare(intent); }

    // ---------- „Teilen“ aus anderen Apps (Screenshots, PDF, Word, Text …) ----------
    private void handleShare(final Intent in) {
        if (in == null) return;
        final String act = in.getAction();
        if (!Intent.ACTION_SEND.equals(act) && !Intent.ACTION_SEND_MULTIPLE.equals(act)) return;
        new Thread(new Runnable() { public void run() {
            ArrayList<Uri> uris = new ArrayList<>();
            try {
                if (Intent.ACTION_SEND_MULTIPLE.equals(act)) { ArrayList<Uri> l = in.getParcelableArrayListExtra(Intent.EXTRA_STREAM); if (l != null) uris.addAll(l); }
                else { Uri u = in.getParcelableExtra(Intent.EXTRA_STREAM); if (u != null) uris.add(u); }
            } catch (Exception e) { /* nichts */ }
            if (uris.isEmpty() && in.getClipData() != null) for (int k = 0; k < in.getClipData().getItemCount(); k++) { Uri u = in.getClipData().getItemAt(k).getUri(); if (u != null) uris.add(u); }
            ArrayList<JSONObject> got = new ArrayList<>();
            for (Uri u : uris) {
                try (InputStream is = getContentResolver().openInputStream(u)) {
                    ByteArrayOutputStream bo = new ByteArrayOutputStream(); byte[] buf = new byte[65536]; int n;
                    while ((n = is.read(buf)) > 0) bo.write(buf, 0, n);
                    String name = null;
                    try (Cursor c = getContentResolver().query(u, new String[]{OpenableColumns.DISPLAY_NAME}, null, null, null)) { if (c != null && c.moveToFirst()) name = c.getString(0); } catch (Exception e) { /* egal */ }
                    String mime = getContentResolver().getType(u);
                    if (name == null || name.isEmpty()) name = "Geteilt." + ext(mime);
                    else if (name.indexOf('.') < 0) name = name + "." + ext(mime);
                    JSONObject o = new JSONObject(); o.put("name", name); o.put("mime", mime == null ? "" : mime);
                    o.put("b64", Base64.encodeToString(bo.toByteArray(), Base64.NO_WRAP)); got.add(o);
                } catch (Exception e) { /* Datei überspringen */ }
            }
            String text = in.getStringExtra(Intent.EXTRA_TEXT);
            if (uris.isEmpty() && text != null && !text.trim().isEmpty()) { try { JSONObject o = new JSONObject(); o.put("text", text); got.add(o); } catch (Exception e) { /* egal */ } }
            synchronized (shared) { shared.addAll(got); }
            runOnUiThread(new Runnable() { public void run() { web.evaluateJavascript("window.spieleSharedReady && window.spieleSharedReady()", null); } });
        }}).start();
        in.setAction(Intent.ACTION_MAIN); // nicht nach Drehen erneut einlesen
    }
    private static String ext(String mime) {
        if (mime == null) return "bin";
        if (mime.startsWith("image/")) return mime.equals("image/jpeg") ? "jpg" : mime.substring(6);
        if (mime.equals("application/pdf")) return "pdf";
        if (mime.equals("text/plain")) return "txt";
        if (mime.contains("wordprocessingml")) return "docx";
        if (mime.contains("presentationml")) return "pptx";
        if (mime.contains("spreadsheetml")) return "xlsx";
        return "bin";
    }

    @Override
    protected void onSaveInstanceState(Bundle out) { super.onSaveInstanceState(out); web.saveState(out); }

    @Override
    protected void onResume() { super.onResume(); if (web != null) web.evaluateJavascript("window.Store && Store.sync()", null); }

    // ---------- Speicherdateien: slot "data" (JSON) und "img" (ZIP) ----------
    private SharedPreferences prefs() { return getSharedPreferences("speicherdateien", MODE_PRIVATE); }
    private Uri storeUri(String slot) { String u = prefs().getString(slot + ".uri", null); return u == null ? null : Uri.parse(u); }

    class Bridge {
        @JavascriptInterface
        public void storagePick(final String slot, final boolean create, final String name) {
            runOnUiThread(new Runnable() { public void run() {
                pendingSlot = slot;
                Intent i = new Intent(create ? Intent.ACTION_CREATE_DOCUMENT : Intent.ACTION_OPEN_DOCUMENT);
                i.addCategory(Intent.CATEGORY_OPENABLE);
                i.setType(create ? ("img".equals(slot) ? "application/zip" : "application/json") : "*/*");
                if (create) i.putExtra(Intent.EXTRA_TITLE, name);
                i.addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION | Intent.FLAG_GRANT_WRITE_URI_PERMISSION | Intent.FLAG_GRANT_PERSISTABLE_URI_PERMISSION);
                try { startActivityForResult(i, REQ_STORE); } catch (Exception e) { picked(slot, false, ""); }
            }});
        }
        @JavascriptInterface
        public String takeShared() {
            synchronized (shared) { JSONArray a = new JSONArray(); for (JSONObject o : shared) a.put(o); shared.clear(); return a.toString(); }
        }
        @JavascriptInterface
        public String storageName(String slot) { return prefs().getString(slot + ".name", ""); }
        @JavascriptInterface
        public String storageRead(String slot) {
            Uri u = storeUri(slot); if (u == null) return "";
            try (InputStream in = getContentResolver().openInputStream(u)) {
                ByteArrayOutputStream bo = new ByteArrayOutputStream(); byte[] buf = new byte[65536]; int n;
                while ((n = in.read(buf)) > 0) bo.write(buf, 0, n);
                return Base64.encodeToString(bo.toByteArray(), Base64.NO_WRAP);
            } catch (Exception e) { return null; }
        }
        @JavascriptInterface
        public boolean storageWrite(String slot, String base64) {
            Uri u = storeUri(slot); if (u == null) return false;
            byte[] b = Base64.decode(base64, Base64.DEFAULT);
            for (String mode : new String[]{"wt", "w"}) {
                try (OutputStream os = getContentResolver().openOutputStream(u, mode)) { os.write(b); return true; } catch (Exception e) { /* nächster Modus */ }
            }
            return false;
        }
        @JavascriptInterface
        public void storageForget(String slot) {
            Uri u = storeUri(slot);
            if (u != null) try { getContentResolver().releasePersistableUriPermission(u, Intent.FLAG_GRANT_READ_URI_PERMISSION | Intent.FLAG_GRANT_WRITE_URI_PERMISSION); } catch (Exception e) { /* egal */ }
            prefs().edit().remove(slot + ".uri").remove(slot + ".name").apply();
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

    private void picked(String slot, boolean ok, String name) {
        web.evaluateJavascript("window.spieleStoragePicked && window.spieleStoragePicked(" + quote(slot) + ", " + ok + ", " + quote(name) + ")", null);
    }

    @Override
    protected void onActivityResult(int req, int res, Intent data) {
        if (req == REQ_OPEN) {
            if (fileCallback != null) {
                Uri[] r = null;
                if (res == RESULT_OK && data != null) {
                    if (data.getClipData() != null) {
                        ClipData cd = data.getClipData(); r = new Uri[cd.getItemCount()];
                        for (int k = 0; k < r.length; k++) r[k] = cd.getItemAt(k).getUri();
                    } else if (data.getData() != null) r = new Uri[]{data.getData()};
                }
                fileCallback.onReceiveValue(r);
                fileCallback = null;
            }
        } else if (req == REQ_CAM) {
            if (fileCallback != null) {
                File f = camUri == null ? null : CamProvider.file(this, camUri.getLastPathSegment());
                boolean ok = res == RESULT_OK && f != null && f.length() > 0;
                fileCallback.onReceiveValue(ok ? new Uri[]{camUri} : null);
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
            web.evaluateJavascript("window.spieleSaved && window.spieleSaved(" + ok + ", " + quote(pendingName) + ")", null);
        } else if (req == REQ_STORE) {
            boolean ok = false; String name = ""; String slot = pendingSlot == null ? "data" : pendingSlot;
            if (res == RESULT_OK && data != null && data.getData() != null) {
                Uri u = data.getData();
                try { getContentResolver().takePersistableUriPermission(u, Intent.FLAG_GRANT_READ_URI_PERMISSION | Intent.FLAG_GRANT_WRITE_URI_PERMISSION); } catch (Exception e) {
                    try { getContentResolver().takePersistableUriPermission(u, Intent.FLAG_GRANT_READ_URI_PERMISSION); } catch (Exception e2) { /* nur für diese Sitzung */ }
                }
                try (Cursor c = getContentResolver().query(u, new String[]{OpenableColumns.DISPLAY_NAME}, null, null, null)) {
                    if (c != null && c.moveToFirst()) name = c.getString(0);
                } catch (Exception e) { /* Name unbekannt */ }
                if (name == null || name.isEmpty()) name = "img".equals(slot) ? "Spielesammlung-Bilder.zip" : "Spielesammlung.json";
                prefs().edit().putString(slot + ".uri", u.toString()).putString(slot + ".name", name).apply();
                ok = true;
            }
            picked(slot, ok, name);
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
        web.evaluateJavascript("window.spieleBack ? window.spieleBack() : false", new ValueCallback<String>() {
            public void onReceiveValue(String handled) {
                if (!"true".equals(handled)) MainActivity.super.onBackPressed();
            }
        });
    }
}
