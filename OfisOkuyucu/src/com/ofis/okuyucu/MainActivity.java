package com.ofis.okuyucu;

import android.app.Activity;
import android.app.AlertDialog;
import android.content.Context;
import android.content.Intent;
import android.content.SharedPreferences;
import android.content.pm.ApplicationInfo;
import android.database.Cursor;
import android.graphics.Bitmap;
import android.graphics.Color;
import android.graphics.Rect;
import android.graphics.Typeface;
import android.graphics.drawable.GradientDrawable;
import android.graphics.pdf.PdfRenderer;
import android.net.Uri;
import android.os.Build;
import android.os.Bundle;
import android.os.Handler;
import android.os.Looper;
import android.os.ParcelFileDescriptor;
import android.print.PrintAttributes;
import android.print.PrintDocumentAdapter;
import android.print.PrintManager;
import android.provider.OpenableColumns;
import android.text.Editable;
import android.text.InputType;
import android.text.TextUtils;
import android.text.TextWatcher;
import android.util.Base64;
import android.util.TypedValue;
import android.view.Gravity;
import android.view.KeyEvent;
import android.view.Menu;
import android.view.MenuItem;
import android.view.PixelCopy;
import android.view.View;
import android.view.WindowInsets;
import android.view.WindowInsetsController;
import android.view.inputmethod.EditorInfo;
import android.view.inputmethod.InputMethodManager;
import android.webkit.JavascriptInterface;
import android.webkit.WebResourceRequest;
import android.webkit.WebResourceResponse;
import android.webkit.WebSettings;
import android.webkit.WebView;
import android.webkit.WebViewClient;
import android.widget.EditText;
import android.widget.LinearLayout;
import android.widget.PopupMenu;
import android.widget.TextView;
import android.widget.Toast;

import org.json.JSONArray;
import org.json.JSONObject;

import java.io.ByteArrayInputStream;
import java.io.ByteArrayOutputStream;
import java.io.File;
import java.io.FileInputStream;
import java.io.FileOutputStream;
import java.io.InputStream;
import java.io.OutputStream;
import java.security.MessageDigest;
import java.util.HashMap;
import java.util.List;
import java.util.Map;

public class MainActivity extends Activity {

    private static final int PICK_FILE = 41;
    private static final int SAVE_FILE = 42;

    // Sayfalar sanal bir https kökenden sunulur; internet izni yoktur, bu kökenin dışı engellenir.
    private static final String HOST = "appassets.androidplatform.net";
    private static final String ORIGIN = "https://" + HOST + "/";
    private static final String HOME = ORIGIN + "index.html";
    private static final String VIEWER = ORIGIN + "viewer.html";

    private static final int BAR = Color.parseColor("#1F3A5F");

    private WebView web;
    private LinearLayout topBar, bottomBar, searchBar, rootView;
    private TextView backBtn, titleView, editBtn, searchBtn, pageCounter, presentBtn, outlineBtn;
    private EditText searchInput;
    private TextView searchCount;
    private boolean inViewer = false, presenting = false;
    private boolean editable = false, editMode = false, dirty = false;
    private boolean jsSearch = false;
    private byte[] pendingSave;
    private SharedPreferences prefs;
    private final Handler ui = new Handler(Looper.getMainLooper());

    // Açılan dosya: yalnızca adresi tutulur, içerik istek geldiğinde akış olarak okunur
    private volatile Uri fileUriObj;
    private volatile String fileName;
    private volatile String fileUri;
    private volatile long fileSize = -1;

    // PDF (Android'in yerleşik çizicisi)
    private final Object pdfLock = new Object();
    private PdfRenderer pdf;
    private ParcelFileDescriptor pdfFd;

    private int dp(float v) {
        return (int) TypedValue.applyDimension(TypedValue.COMPLEX_UNIT_DIP, v, getResources().getDisplayMetrics());
    }

    private TextView icon(String text, float sp, int color) {
        TextView t = new TextView(this);
        t.setText(text);
        t.setTextColor(color);
        t.setTextSize(TypedValue.COMPLEX_UNIT_SP, sp);
        t.setGravity(Gravity.CENTER);
        return t;
    }

    private boolean night() { return prefs.getBoolean("night", false); }
    private boolean readMode() { return prefs.getBoolean("read", false); }

    @Override
    protected void onCreate(Bundle savedInstanceState) {
        super.onCreate(savedInstanceState);
        prefs = getSharedPreferences("reader", Context.MODE_PRIVATE);
        getWindow().setStatusBarColor(BAR);

        LinearLayout root = new LinearLayout(this);
        rootView = root;
        root.setOrientation(LinearLayout.VERTICAL);

        // --- Üst çubuk ---
        topBar = new LinearLayout(this);
        topBar.setOrientation(LinearLayout.HORIZONTAL);
        topBar.setGravity(Gravity.CENTER_VERTICAL);
        topBar.setBackgroundColor(BAR);
        topBar.setPadding(dp(4), 0, dp(2), 0);
        topBar.setElevation(dp(4));

        backBtn = icon("←", 24, Color.WHITE);
        backBtn.setOnClickListener(v -> confirmLeave(this::goHome));
        backBtn.setVisibility(View.GONE);
        topBar.addView(backBtn, new LinearLayout.LayoutParams(dp(48), dp(48)));

        titleView = new TextView(this);
        titleView.setText("Reader");
        titleView.setTextColor(Color.WHITE);
        titleView.setTextSize(TypedValue.COMPLEX_UNIT_SP, 18);
        titleView.setTypeface(Typeface.DEFAULT_BOLD);
        titleView.setSingleLine(true);
        titleView.setEllipsize(TextUtils.TruncateAt.MIDDLE);
        titleView.setPadding(dp(10), 0, dp(8), 0);
        topBar.addView(titleView, new LinearLayout.LayoutParams(0, LinearLayout.LayoutParams.WRAP_CONTENT, 1));

        editBtn = new TextView(this);
        editBtn.setTextColor(Color.WHITE);
        editBtn.setTypeface(Typeface.DEFAULT_BOLD);
        editBtn.setTextSize(TypedValue.COMPLEX_UNIT_SP, 14);
        editBtn.setPadding(dp(14), dp(8), dp(14), dp(8));
        GradientDrawable editBg = new GradientDrawable();
        editBg.setColor(Color.parseColor("#217346"));
        editBg.setCornerRadius(dp(18));
        editBtn.setBackground(editBg);
        editBtn.setVisibility(View.GONE);
        editBtn.setOnClickListener(v -> {
            if (!editMode) {
                editMode = true;
                updateEditBtn();
                web.evaluateJavascript("window.setEditMode && window.setEditMode(true)", null);
                Toast.makeText(this, isSheet() ? "Düzenleme modu: değiştirmek istediğiniz hücreye dokunun" : "Düzenleme modu: değiştirmek istediğiniz metne dokunun", Toast.LENGTH_LONG).show();
            } else {
                web.evaluateJavascript("window.saveWorkbook && window.saveWorkbook()", null);
            }
        });
        LinearLayout.LayoutParams ep = new LinearLayout.LayoutParams(LinearLayout.LayoutParams.WRAP_CONTENT, LinearLayout.LayoutParams.WRAP_CONTENT);
        ep.setMarginEnd(dp(4));
        topBar.addView(editBtn, ep);

        searchBtn = icon("🔍", 18, Color.WHITE);
        searchBtn.setVisibility(View.GONE);
        searchBtn.setOnClickListener(v -> showSearch(searchBar.getVisibility() != View.VISIBLE));
        topBar.addView(searchBtn, new LinearLayout.LayoutParams(dp(44), dp(48)));

        TextView menuBtn = icon("⋮", 24, Color.WHITE);
        menuBtn.setOnClickListener(this::showMenu);
        topBar.addView(menuBtn, new LinearLayout.LayoutParams(dp(40), dp(48)));
        root.addView(topBar, new LinearLayout.LayoutParams(LinearLayout.LayoutParams.MATCH_PARENT, dp(56)));

        // --- Arama çubuğu ---
        searchBar = new LinearLayout(this);
        searchBar.setOrientation(LinearLayout.HORIZONTAL);
        searchBar.setGravity(Gravity.CENTER_VERTICAL);
        searchBar.setBackgroundColor(Color.parseColor("#F3F5F8"));
        searchBar.setPadding(dp(10), dp(2), dp(4), dp(2));
        searchBar.setVisibility(View.GONE);
        searchInput = new EditText(this);
        searchInput.setHint("Belgede ara…");
        searchInput.setSingleLine(true);
        searchInput.setTextSize(TypedValue.COMPLEX_UNIT_SP, 16);
        searchInput.setImeOptions(EditorInfo.IME_ACTION_SEARCH);
        searchInput.setInputType(InputType.TYPE_CLASS_TEXT);
        searchInput.addTextChangedListener(new TextWatcher() {
            public void beforeTextChanged(CharSequence s, int a, int b, int c) { }
            public void onTextChanged(CharSequence s, int a, int b, int c) { }
            public void afterTextChanged(Editable s) { runSearch(s.toString()); }
        });
        searchInput.setOnEditorActionListener((v, actionId, ev) -> {
            if (actionId == EditorInfo.IME_ACTION_SEARCH || (ev != null && ev.getKeyCode() == KeyEvent.KEYCODE_ENTER)) {
                searchStep(true);
                return true;
            }
            return false;
        });
        searchBar.addView(searchInput, new LinearLayout.LayoutParams(0, LinearLayout.LayoutParams.WRAP_CONTENT, 1));
        searchCount = new TextView(this);
        searchCount.setTextColor(Color.parseColor("#5f6b7a"));
        searchCount.setPadding(dp(6), 0, dp(6), 0);
        searchBar.addView(searchCount);
        int dark = Color.parseColor("#1F3A5F");
        TextView up = icon("▲", 16, dark), down = icon("▼", 16, dark), close = icon("✕", 18, dark);
        up.setOnClickListener(v -> searchStep(false));
        down.setOnClickListener(v -> searchStep(true));
        close.setOnClickListener(v -> showSearch(false));
        searchBar.addView(up, new LinearLayout.LayoutParams(dp(40), dp(44)));
        searchBar.addView(down, new LinearLayout.LayoutParams(dp(40), dp(44)));
        searchBar.addView(close, new LinearLayout.LayoutParams(dp(40), dp(44)));
        root.addView(searchBar, new LinearLayout.LayoutParams(LinearLayout.LayoutParams.MATCH_PARENT, LinearLayout.LayoutParams.WRAP_CONTENT));

        // --- Belge alanı ---
        WebView.setWebContentsDebuggingEnabled((getApplicationInfo().flags & ApplicationInfo.FLAG_DEBUGGABLE) != 0);
        web = new WebView(this);
        WebSettings s = web.getSettings();
        s.setJavaScriptEnabled(true);
        s.setDomStorageEnabled(true);
        s.setAllowFileAccess(false);
        s.setAllowContentAccess(false);
        s.setSupportZoom(true);
        s.setBuiltInZoomControls(true);
        s.setDisplayZoomControls(false);
        s.setUseWideViewPort(true);
        s.setLoadWithOverviewMode(true);
        s.setTextZoom(100);
        applyWebBg();
        web.addJavascriptInterface(new Bridge(), "Android");
        web.setWebChromeClient(new android.webkit.WebChromeClient());
        web.setWebViewClient(new LocalClient());
        web.setFindListener((active, count, done) -> {
            if (!jsSearch && done) searchCount.setText(count == 0 ? "0" : (active + 1) + "/" + count);
        });
        root.addView(web, new LinearLayout.LayoutParams(LinearLayout.LayoutParams.MATCH_PARENT, 0, 1));

        // --- Alt çubuk (belge açıkken) ---
        bottomBar = new LinearLayout(this);
        bottomBar.setOrientation(LinearLayout.HORIZONTAL);
        bottomBar.setGravity(Gravity.CENTER_VERTICAL);
        bottomBar.setBackgroundColor(Color.WHITE);
        bottomBar.setElevation(dp(8));
        bottomBar.setPadding(dp(4), 0, dp(4), 0);
        bottomBar.setVisibility(View.GONE);
        outlineBtn = bottomButton("☰", "İçindekiler", v -> showOutline());
        pageCounter = new TextView(this);
        pageCounter.setTextColor(dark);
        pageCounter.setTypeface(Typeface.DEFAULT_BOLD);
        pageCounter.setTextSize(TypedValue.COMPLEX_UNIT_SP, 14);
        pageCounter.setGravity(Gravity.CENTER);
        TextView fit = bottomButton("⤢", "Sığdır", v -> fitToScreen());
        presentBtn = bottomButton("▶", "Sunum", v -> startPresentation());
        presentBtn.setVisibility(View.GONE);
        TextView share = bottomButton("⇪", "Paylaş", v -> shareFile());
        bottomBar.addView(outlineBtn, new LinearLayout.LayoutParams(0, dp(56), 1));
        bottomBar.addView(pageCounter, new LinearLayout.LayoutParams(0, dp(56), 1.2f));
        bottomBar.addView(fit, new LinearLayout.LayoutParams(0, dp(56), 1));
        bottomBar.addView(presentBtn, new LinearLayout.LayoutParams(0, dp(56), 1));
        bottomBar.addView(share, new LinearLayout.LayoutParams(0, dp(56), 1));
        root.addView(bottomBar, new LinearLayout.LayoutParams(LinearLayout.LayoutParams.MATCH_PARENT, dp(56)));

        // Android 15+ uygulamayı kenardan kenara çizer: üst çubuğu durum çubuğunun,
        // içeriği gezinme çubuğunun/klavyenin altına itmemek için boşlukları kendimiz veriyoruz.
        root.setBackgroundColor(Color.WHITE);
        root.setOnApplyWindowInsetsListener((v, insets) -> {
            android.graphics.Insets bars = insets.getInsets(WindowInsets.Type.systemBars() | WindowInsets.Type.displayCutout());
            android.graphics.Insets ime = insets.getInsets(WindowInsets.Type.ime());
            int top = bars.top;
            topBar.setPadding(dp(4), top, dp(2), 0);
            android.view.ViewGroup.LayoutParams lp = topBar.getLayoutParams();
            if (lp.height != dp(56) + top) { lp.height = dp(56) + top; topBar.setLayoutParams(lp); }
            int extraTop = topBar.getVisibility() == View.VISIBLE ? 0 : top;
            v.setPadding(bars.left, extraTop, bars.right, Math.max(bars.bottom, ime.bottom));
            return WindowInsets.CONSUMED;
        });
        setContentView(root);
        applyWebBg();
        web.loadUrl(HOME);
        handleIntent(getIntent());
    }

    private TextView bottomButton(String glyph, String label, View.OnClickListener l) {
        TextView t = new TextView(this);
        t.setText(glyph + "\n" + label);
        t.setTextColor(Color.parseColor("#1F3A5F"));
        t.setTextSize(TypedValue.COMPLEX_UNIT_SP, 11);
        t.setGravity(Gravity.CENTER);
        t.setLineSpacing(0, 1.1f);
        t.setOnClickListener(l);
        return t;
    }

    private void applyWebBg() {
        web.setBackgroundColor(night() ? Color.parseColor("#121212") : Color.parseColor("#E4E8EE"));
        if (bottomBar != null) bottomBar.setBackgroundColor(night() ? Color.parseColor("#1E2329") : Color.WHITE);
        // gezinme çubuğunun arkası: alt çubukla aynı renk; simgeler zemine göre açık/koyu
        if (rootView != null && !presenting) rootView.setBackgroundColor(night() ? Color.parseColor("#1E2329") : Color.WHITE);
        if (Build.VERSION.SDK_INT >= 30) {
            WindowInsetsController c = getWindow().getInsetsController();
            if (c != null) c.setSystemBarsAppearance(night() ? 0 : WindowInsetsController.APPEARANCE_LIGHT_NAVIGATION_BARS,
                    WindowInsetsController.APPEARANCE_LIGHT_NAVIGATION_BARS | WindowInsetsController.APPEARANCE_LIGHT_STATUS_BARS);
        }
    }

    /* ---------- Yerel sunucu (çevrimdışı) ---------- */
    private class LocalClient extends WebViewClient {
        @Override
        public boolean shouldOverrideUrlLoading(WebView view, WebResourceRequest request) {
            return !HOST.equals(request.getUrl().getHost());
        }

        @Override
        public WebResourceResponse shouldInterceptRequest(WebView view, WebResourceRequest request) {
            Uri u = request.getUrl();
            if (!HOST.equals(u.getHost())) return status(403);
            String path = u.getPath() == null ? "/" : u.getPath();
            try {
                if (path.equals("/file")) {
                    Uri f = fileUriObj;
                    if (f == null) return status(404);
                    InputStream in = getContentResolver().openInputStream(f);
                    Map<String, String> h = new HashMap<>();
                    h.put("Cache-Control", "no-store");
                    if (fileSize > 0) h.put("X-File-Size", String.valueOf(fileSize));
                    return new WebResourceResponse("application/octet-stream", null, 200, "OK", h, in);
                }
                if (path.equals("/pdf/info")) return json(pdfInfo());
                if (path.startsWith("/pdf/page/")) {
                    int n = Integer.parseInt(path.substring(10));
                    String w = u.getQueryParameter("w");
                    byte[] jpg = pdfPage(n, w == null ? 1600 : Integer.parseInt(w));
                    if (jpg == null) return status(404);
                    return new WebResourceResponse("image/jpeg", null, new ByteArrayInputStream(jpg));
                }
                if (path.startsWith("/pdf/text/")) {
                    String t = pdfText(Integer.parseInt(path.substring(10)));
                    if (t == null) return status(404);
                    return new WebResourceResponse("text/plain", "utf-8", new ByteArrayInputStream(t.getBytes("UTF-8")));
                }
                if (path.startsWith("/thumb/")) {
                    String name = path.substring(7);
                    if (!name.matches("[a-f0-9]{32}\\.jpg")) return status(404); // yalnız kendi önizleme dosyalarımız
                    File f = new File(thumbDir(), name);
                    if (!f.exists()) return status(404);
                    return new WebResourceResponse("image/jpeg", null, new FileInputStream(f));
                }
                String asset = path.substring(1);
                if (asset.isEmpty()) asset = "index.html";
                InputStream in = getAssets().open(asset);
                return new WebResourceResponse(mime(asset), isText(asset) ? "utf-8" : null, in);
            } catch (Throwable t) {
                return status(404);
            }
        }
    }

    private static WebResourceResponse status(int code) {
        return new WebResourceResponse("text/plain", "utf-8", code, code == 403 ? "Blocked" : "Not Found", null, new ByteArrayInputStream(new byte[0]));
    }

    private static WebResourceResponse json(String s) throws Exception {
        if (s == null) return status(404);
        return new WebResourceResponse("application/json", "utf-8", new ByteArrayInputStream(s.getBytes("UTF-8")));
    }

    private static String mime(String p) {
        if (p.endsWith(".html")) return "text/html";
        if (p.endsWith(".js") || p.endsWith(".mjs")) return "application/javascript";
        if (p.endsWith(".css")) return "text/css";
        if (p.endsWith(".png")) return "image/png";
        if (p.endsWith(".svg")) return "image/svg+xml";
        if (p.endsWith(".wasm")) return "application/wasm";
        return "application/octet-stream";
    }

    private static boolean isText(String p) {
        return p.endsWith(".html") || p.endsWith(".js") || p.endsWith(".mjs") || p.endsWith(".css") || p.endsWith(".svg");
    }

    /* ---------- PDF ---------- */
    private static boolean looksPdf(byte[] head, String name) {
        if (head.length >= 4 && head[0] == '%' && head[1] == 'P' && head[2] == 'D' && head[3] == 'F') return true;
        return name != null && name.toLowerCase().endsWith(".pdf");
    }

    private void closePdf() {
        synchronized (pdfLock) {
            try { if (pdf != null) pdf.close(); } catch (Throwable ignored) { }
            try { if (pdfFd != null) pdfFd.close(); } catch (Throwable ignored) { }
            pdf = null; pdfFd = null;
        }
    }

    /** PDF'i açar. Parola gerekirse null döner ve "needPassword" atılır. */
    private void openPdf(Uri uri, String password) throws Exception {
        closePdf();
        ParcelFileDescriptor fd;
        try {
            fd = getContentResolver().openFileDescriptor(uri, "r");
            if (fd == null) throw new Exception("açılamadı");
        } catch (Throwable t) { // aranabilir değilse önbelleğe kopyala
            File tmp = new File(getCacheDir(), "current.pdf");
            try (InputStream in = getContentResolver().openInputStream(uri); OutputStream out = new FileOutputStream(tmp)) {
                byte[] b = new byte[65536]; int n;
                while ((n = in.read(b)) > 0) out.write(b, 0, n);
            }
            fd = ParcelFileDescriptor.open(tmp, ParcelFileDescriptor.MODE_READ_ONLY);
        }
        PdfRenderer r;
        try {
            if (password != null && Build.VERSION.SDK_INT >= 35) {
                r = new PdfRenderer(fd, new android.graphics.pdf.LoadParams.Builder().setPassword(password).build());
            } else {
                r = new PdfRenderer(fd);
            }
        } catch (SecurityException se) {
            fd.close();
            throw new SecurityException("needPassword");
        }
        synchronized (pdfLock) { pdf = r; pdfFd = fd; }
    }

    private String pdfInfo() throws Exception {
        synchronized (pdfLock) {
            if (pdf == null) return null;
            JSONObject o = new JSONObject();
            JSONArray sizes = new JSONArray();
            int n = pdf.getPageCount();
            for (int i = 0; i < n; i++) {
                PdfRenderer.Page p = pdf.openPage(i);
                sizes.put(new JSONArray().put(p.getWidth()).put(p.getHeight()));
                p.close();
            }
            o.put("pages", n);
            o.put("sizes", sizes);
            o.put("text", Build.VERSION.SDK_INT >= 35);
            return o.toString();
        }
    }

    private byte[] pdfPage(int index, int width) {
        width = Math.max(200, Math.min(width, 4000));
        Bitmap bmp = null;
        try {
            synchronized (pdfLock) {
                if (pdf == null || index < 0 || index >= pdf.getPageCount()) return null;
                PdfRenderer.Page p = pdf.openPage(index);
                int h = Math.max(1, Math.round(width * (float) p.getHeight() / p.getWidth()));
                if ((long) width * h > 16_000_000L) { // bellek sınırı
                    float k = (float) Math.sqrt(16_000_000.0 / ((long) width * h));
                    width = Math.round(width * k); h = Math.round(h * k);
                }
                bmp = Bitmap.createBitmap(width, h, Bitmap.Config.ARGB_8888);
                bmp.eraseColor(Color.WHITE);
                p.render(bmp, null, null, PdfRenderer.Page.RENDER_MODE_FOR_DISPLAY);
                p.close();
            }
            ByteArrayOutputStream out = new ByteArrayOutputStream();
            bmp.compress(Bitmap.CompressFormat.JPEG, 88, out);
            return out.toByteArray();
        } catch (Throwable t) {
            return null;
        } finally {
            if (bmp != null) bmp.recycle();
        }
    }

    private String pdfText(int index) {
        if (Build.VERSION.SDK_INT < 35) return null;
        synchronized (pdfLock) {
            if (pdf == null || index < 0 || index >= pdf.getPageCount()) return null;
            try {
                PdfRenderer.Page p = pdf.openPage(index);
                StringBuilder sb = new StringBuilder();
                List<android.graphics.pdf.content.PdfPageTextContent> list = p.getTextContents();
                for (android.graphics.pdf.content.PdfPageTextContent c : list) sb.append(c.getText()).append('\n');
                p.close();
                return sb.toString();
            } catch (Throwable t) {
                return "";
            }
        }
    }

    private void askPdfPassword(Uri uri) {
        if (Build.VERSION.SDK_INT < 35) {
            Toast.makeText(this, "Parolalı PDF'ler Android 15 ve üzerinde açılabilir.", Toast.LENGTH_LONG).show();
            return;
        }
        final EditText input = new EditText(this);
        input.setInputType(InputType.TYPE_CLASS_TEXT | InputType.TYPE_TEXT_VARIATION_PASSWORD);
        LinearLayout box = new LinearLayout(this);
        box.setPadding(dp(20), dp(8), dp(20), 0);
        box.addView(input, new LinearLayout.LayoutParams(LinearLayout.LayoutParams.MATCH_PARENT, LinearLayout.LayoutParams.WRAP_CONTENT));
        new AlertDialog.Builder(this)
                .setTitle("Parola gerekli")
                .setMessage("Bu PDF parola ile korunuyor.")
                .setView(box)
                .setPositiveButton("Aç", (d, w) -> {
                    try {
                        openPdf(uri, input.getText().toString());
                        showDocument(uri);
                    } catch (SecurityException se) {
                        Toast.makeText(this, "Parola yanlış.", Toast.LENGTH_LONG).show();
                    } catch (Throwable t) {
                        Toast.makeText(this, "PDF açılamadı: " + t.getMessage(), Toast.LENGTH_LONG).show();
                    }
                })
                .setNegativeButton("İptal", null)
                .show();
    }

    /* ---------- Menü ---------- */
    private void showMenu(View anchor) {
        PopupMenu pm = new PopupMenu(this, anchor);
        Menu m = pm.getMenu();
        m.add(0, 1, 0, "Dosya Aç");
        if (inViewer) {
            MenuItem r = m.add(0, 3, 1, "Okuma modu (telefona uygun)");
            r.setCheckable(true);
            r.setChecked(readMode());
            m.add(0, 4, 2, "Yazdır / PDF olarak kaydet");
        }
        MenuItem n = m.add(0, 2, 3, "Gece modu");
        n.setCheckable(true);
        n.setChecked(night());
        pm.setOnMenuItemClickListener(item -> {
            switch (item.getItemId()) {
                case 1: confirmLeave(this::pickFile); break;
                case 2: setNight(!night()); break;
                case 3:
                    prefs.edit().putBoolean("read", !readMode()).apply();
                    reloadViewer();
                    break;
                case 4: web.evaluateJavascript("window.preparePrint ? window.preparePrint() : Android.doPrint()", null); break;
            }
            return true;
        });
        pm.show();
    }

    private void setNight(boolean on) {
        prefs.edit().putBoolean("night", on).apply();
        applyWebBg();
        web.evaluateJavascript("window.setNight && window.setNight(" + on + ")", null);
    }

    private String viewerUrl() {
        if (presenting) return VIEWER + "?present=1";
        return readMode() ? VIEWER + "?read=1" : VIEWER;
    }

    private void reloadViewer() {
        if (!inViewer) return;
        if (dirty) { Toast.makeText(this, "Önce değişiklikleri kaydedin.", Toast.LENGTH_SHORT).show(); return; }
        resetEdit();
        web.loadUrl(viewerUrl());
    }

    /* ---------- Alt çubuk işlevleri ---------- */
    private void fitToScreen() {
        web.evaluateJavascript("(visualViewport.width / document.documentElement.clientWidth)", v -> {
            try {
                float f = Float.parseFloat(v);
                if (f > 0.01f && Math.abs(f - 1f) > 0.02f) web.zoomBy(Math.max(0.02f, Math.min(f, 50f)));
                web.evaluateJavascript("window.scrollTo(0, window.scrollY)", null);
            } catch (Throwable ignored) { }
        });
    }

    private void shareFile() {
        if (fileUriObj == null) return;
        Intent i = new Intent(Intent.ACTION_SEND);
        String type = getContentResolver().getType(fileUriObj);
        i.setType(type == null ? "application/octet-stream" : type);
        i.putExtra(Intent.EXTRA_STREAM, fileUriObj);
        i.addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION);
        try {
            startActivity(Intent.createChooser(i, "Paylaş"));
        } catch (Throwable t) {
            Toast.makeText(this, "Paylaşılamadı", Toast.LENGTH_SHORT).show();
        }
    }

    private void showOutline() {
        web.evaluateJavascript("window.getOutline ? window.getOutline() : '[]'", v -> {
            try {
                JSONArray arr = new JSONArray(new JSONArray("[" + v + "]").getString(0));
                if (arr.length() == 0) { Toast.makeText(this, "Bu belgede başlık bulunamadı.", Toast.LENGTH_SHORT).show(); return; }
                String[] items = new String[arr.length()];
                for (int i = 0; i < arr.length(); i++) {
                    JSONObject o = arr.getJSONObject(i);
                    int lvl = o.optInt("l", 1);
                    StringBuilder pad = new StringBuilder();
                    for (int k = 1; k < lvl; k++) pad.append("    ");
                    items[i] = pad + o.optString("t");
                }
                new AlertDialog.Builder(this)
                        .setTitle("İçindekiler")
                        .setItems(items, (d, which) -> web.evaluateJavascript("window.goOutline(" + which + ")", null))
                        .show();
            } catch (Throwable t) {
                Toast.makeText(this, "İçindekiler alınamadı", Toast.LENGTH_SHORT).show();
            }
        });
    }

    private void setFullscreen(boolean on) {
        if (Build.VERSION.SDK_INT >= 30) {
            WindowInsetsController c = getWindow().getInsetsController();
            if (c != null) {
                if (on) {
                    c.hide(WindowInsets.Type.systemBars());
                    c.setSystemBarsBehavior(WindowInsetsController.BEHAVIOR_SHOW_TRANSIENT_BARS_BY_SWIPE);
                } else c.show(WindowInsets.Type.systemBars());
            }
        } else {
            getWindow().getDecorView().setSystemUiVisibility(on
                    ? View.SYSTEM_UI_FLAG_FULLSCREEN | View.SYSTEM_UI_FLAG_HIDE_NAVIGATION | View.SYSTEM_UI_FLAG_IMMERSIVE_STICKY
                    : 0);
        }
    }

    private void startPresentation() {
        if (dirty) return;
        presenting = true;
        topBar.setVisibility(View.GONE);
        bottomBar.setVisibility(View.GONE);
        searchBar.setVisibility(View.GONE);
        setFullscreen(true);
        rootView.setBackgroundColor(Color.BLACK);
        rootView.requestApplyInsets();
        web.setBackgroundColor(Color.BLACK);
        web.loadUrl(viewerUrl());
        Toast.makeText(this, "Kaydırarak slayt değiştirin · çıkmak için Geri", Toast.LENGTH_SHORT).show();
    }

    private void stopPresentation() {
        presenting = false;
        setFullscreen(false);
        topBar.setVisibility(View.VISIBLE);
        bottomBar.setVisibility(View.VISIBLE);
        rootView.requestApplyInsets();
        applyWebBg();
        web.loadUrl(viewerUrl());
    }

    private void doPrint() {
        PrintManager pm = (PrintManager) getSystemService(Context.PRINT_SERVICE);
        String job = fileName == null ? "Reader" : fileName.replaceAll("\\.[^.]+$", "");
        PrintDocumentAdapter adapter = web.createPrintDocumentAdapter(job);
        pm.print(job, adapter, new PrintAttributes.Builder().build());
    }

    /* ---------- Küçük önizleme (ana ekran kartları) ---------- */
    private File thumbDir() {
        File d = new File(getFilesDir(), "thumbs");
        if (!d.exists()) d.mkdirs();
        return d;
    }

    static String md5(String s) {
        try {
            byte[] h = MessageDigest.getInstance("MD5").digest(s.getBytes("UTF-8"));
            StringBuilder b = new StringBuilder();
            for (byte x : h) b.append(String.format("%02x", x));
            return b.toString();
        } catch (Throwable t) { return "x"; }
    }

    private void captureThumb() {
        final String uri = fileUri;
        if (uri == null || presenting || web.getWidth() == 0 || web.getHeight() == 0) return;
        int[] loc = new int[2];
        web.getLocationInWindow(loc);
        int w = web.getWidth(), h = Math.min(web.getHeight(), Math.round(web.getWidth() * 1.3f));
        Bitmap full = Bitmap.createBitmap(w, h, Bitmap.Config.ARGB_8888);
        try {
            PixelCopy.request(getWindow(), new Rect(loc[0], loc[1], loc[0] + w, loc[1] + h), full, result -> {
                if (result != PixelCopy.SUCCESS) { full.recycle(); return; }
                new Thread(() -> {
                    try {
                        int tw = 360, th = Math.round(360f * h / w);
                        Bitmap small = Bitmap.createScaledBitmap(full, tw, th, true);
                        try (FileOutputStream out = new FileOutputStream(new File(thumbDir(), md5(uri) + ".jpg"))) {
                            small.compress(Bitmap.CompressFormat.JPEG, 80, out);
                        }
                        small.recycle();
                    } catch (Throwable ignored) { } finally { full.recycle(); }
                }).start();
            }, ui);
        } catch (Throwable t) {
            full.recycle();
        }
    }

    /* ---------- Arama ---------- */
    private void showSearch(boolean show) {
        InputMethodManager imm = (InputMethodManager) getSystemService(Context.INPUT_METHOD_SERVICE);
        if (show) {
            searchBar.setVisibility(View.VISIBLE);
            searchInput.requestFocus();
            imm.showSoftInput(searchInput, InputMethodManager.SHOW_IMPLICIT);
        } else {
            searchBar.setVisibility(View.GONE);
            imm.hideSoftInputFromWindow(searchInput.getWindowToken(), 0);
            web.clearMatches();
            web.evaluateJavascript("window.appSearch && window.appSearch('', 0)", null);
            searchInput.setText("");
            searchCount.setText("");
        }
    }

    private void runSearch(String q) {
        if (q.isEmpty()) {
            web.clearMatches();
            web.evaluateJavascript("window.appSearch && window.appSearch('', 0)", null);
            searchCount.setText("");
            return;
        }
        web.evaluateJavascript("window.appSearch ? window.appSearch(" + jsString(q) + ", 0) : null", res -> {
            if (res == null || "null".equals(res)) {
                jsSearch = false;
                web.findAllAsync(q);
            } else {
                jsSearch = true;
                web.clearMatches();
                searchCount.setText(unquote(res));
            }
        });
    }

    private void searchStep(boolean forward) {
        String q = searchInput.getText().toString();
        if (q.isEmpty()) return;
        if (jsSearch) {
            web.evaluateJavascript("window.appSearch(" + jsString(q) + "," + (forward ? 1 : -1) + ")", res -> searchCount.setText(unquote(res)));
        } else {
            web.findNext(forward);
        }
    }

    private static String unquote(String s) {
        if (s == null || "null".equals(s)) return "";
        if (s.length() >= 2 && s.startsWith("\"")) return s.substring(1, s.length() - 1);
        return s;
    }

    /* ---------- Dosya açma ---------- */
    @Override
    protected void onNewIntent(Intent intent) {
        super.onNewIntent(intent);
        setIntent(intent);
        handleIntent(intent);
    }

    private void handleIntent(Intent intent) {
        if (intent == null) return;
        Uri uri = null;
        String action = intent.getAction();
        if (Intent.ACTION_VIEW.equals(action)) uri = intent.getData();
        else if (Intent.ACTION_SEND.equals(action)) uri = intent.getParcelableExtra(Intent.EXTRA_STREAM);
        if (uri != null) loadUri(uri);
    }

    private void loadUri(final Uri uri) {
        byte[] head = new byte[8];
        try (InputStream in = getContentResolver().openInputStream(uri)) {
            if (in == null) throw new Exception("erişilemedi");
            int n = in.read(head);
            if (n < 0) head = new byte[0];
        } catch (Throwable t) {
            Toast.makeText(this, "Dosya açılamadı: " + (t.getMessage() == null ? t : t.getMessage()), Toast.LENGTH_LONG).show();
            return;
        }
        String name = queryName(uri);
        closePdf();
        if (looksPdf(head, name)) {
            try {
                openPdf(uri, null);
            } catch (SecurityException se) {
                if (Build.VERSION.SDK_INT >= 35) {
                    setFile(uri, name);
                    askPdfPassword(uri);
                    return;
                }
                closePdf(); // eski Android: parolalı PDF'i yerleşik motor denesin
            } catch (Throwable t) {
                // Android'in PDF çizicisi açamadı (bozuk/alışılmadık PDF): uygulamanın kendi PDF motoru dener
                closePdf();
            }
        }
        setFile(uri, name);
        showDocument(uri);
    }

    private void setFile(Uri uri, String name) {
        fileName = name;
        fileSize = querySize(uri);
        fileUriObj = uri;
        fileUri = uri.toString();
    }

    private void showDocument(Uri uri) {
        resetEdit();
        showSearch(false);
        presenting = false;
        inViewer = true;
        backBtn.setVisibility(View.VISIBLE);
        searchBtn.setVisibility(View.VISIBLE);
        bottomBar.setVisibility(View.VISIBLE);
        presentBtn.setVisibility(View.GONE);
        pageCounter.setText("");
        titleView.setText(fileName);
        web.clearHistory();
        web.loadUrl(viewerUrl());
    }

    private void resetEdit() {
        editable = false; editMode = false; dirty = false; pendingSave = null;
        updateEditBtn();
    }

    private void updateEditBtn() {
        editBtn.setVisibility(editable && inViewer ? View.VISIBLE : View.GONE);
        editBtn.setText(editMode ? (dirty ? "Kaydet •" : "Kaydet") : "Düzenle");
    }

    private boolean isSheet() {
        String n = fileName == null ? "" : fileName.toLowerCase();
        return n.matches(".*\\.(xlsx|xlsm|xls|xltx|xlsb|ods|csv|tsv)$");
    }

    private void confirmLeave(Runnable then) {
        if (!dirty) { then.run(); return; }
        new AlertDialog.Builder(this)
                .setTitle("Kaydedilmemiş değişiklikler")
                .setMessage("Yaptığınız değişiklikler kaydedilmedi. Yine de çıkılsın mı?")
                .setPositiveButton("Çık", (d, w) -> { dirty = false; then.run(); })
                .setNegativeButton("Vazgeç", null)
                .show();
    }

    private void goHome() {
        resetEdit();
        showSearch(false);
        closePdf();
        inViewer = false;
        presenting = false;
        fileUriObj = null;
        backBtn.setVisibility(View.GONE);
        searchBtn.setVisibility(View.GONE);
        bottomBar.setVisibility(View.GONE);
        titleView.setText("Reader");
        web.loadUrl(HOME);
    }

    private void pickFile() {
        Intent i = new Intent(Intent.ACTION_OPEN_DOCUMENT);
        i.addCategory(Intent.CATEGORY_OPENABLE);
        i.setType("*/*");
        i.addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION | Intent.FLAG_GRANT_WRITE_URI_PERMISSION | Intent.FLAG_GRANT_PERSISTABLE_URI_PERMISSION);
        try {
            startActivityForResult(i, PICK_FILE);
        } catch (Throwable t) {
            Intent g = new Intent(Intent.ACTION_GET_CONTENT);
            g.addCategory(Intent.CATEGORY_OPENABLE);
            g.setType("*/*");
            startActivityForResult(g, PICK_FILE);
        }
    }

    private String queryName(Uri uri) {
        String name = null;
        try (Cursor c = getContentResolver().query(uri, new String[]{OpenableColumns.DISPLAY_NAME}, null, null, null)) {
            if (c != null && c.moveToFirst()) name = c.getString(0);
        } catch (Throwable ignored) { }
        if (name == null) {
            name = uri.getLastPathSegment();
            if (name != null && name.contains("/")) name = name.substring(name.lastIndexOf('/') + 1);
        }
        return name == null ? "dosya" : name;
    }

    private long querySize(Uri uri) {
        try (Cursor c = getContentResolver().query(uri, new String[]{OpenableColumns.SIZE}, null, null, null)) {
            if (c != null && c.moveToFirst() && !c.isNull(0)) return c.getLong(0);
        } catch (Throwable ignored) { }
        return -1;
    }

    @Override
    protected void onActivityResult(int requestCode, int resultCode, Intent data) {
        super.onActivityResult(requestCode, resultCode, data);
        if (requestCode == PICK_FILE && resultCode == RESULT_OK && data != null && data.getData() != null) {
            Uri uri = data.getData();
            try {
                getContentResolver().takePersistableUriPermission(uri, Intent.FLAG_GRANT_READ_URI_PERMISSION | Intent.FLAG_GRANT_WRITE_URI_PERMISSION);
            } catch (Throwable t) {
                try { getContentResolver().takePersistableUriPermission(uri, Intent.FLAG_GRANT_READ_URI_PERMISSION); } catch (Throwable ignored) { }
            }
            loadUri(uri);
        } else if (requestCode == SAVE_FILE) {
            if (resultCode == RESULT_OK && data != null && data.getData() != null && pendingSave != null) {
                writeTo(data.getData(), "w");
            } else pendingSave = null;
        }
    }

    @Override
    public void onBackPressed() {
        if (presenting) stopPresentation();
        else if (searchBar.getVisibility() == View.VISIBLE) showSearch(false);
        else if (inViewer) confirmLeave(this::goHome);
        else super.onBackPressed();
    }

    @Override
    protected void onDestroy() {
        closePdf();
        super.onDestroy();
    }

    private static String jsString(String s) {
        StringBuilder b = new StringBuilder("\"");
        for (char c : s.toCharArray()) {
            if (c == '"' || c == '\\') b.append('\\').append(c);
            else if (c < 0x20 || c == 0x2028 || c == 0x2029) b.append(String.format("\\u%04x", (int) c));
            else b.append(c);
        }
        return b.append('"').toString();
    }

    /* ---------- Excel düzenleme ---------- */
    private void showCellEditor(String ref, String value) {
        final EditText input = new EditText(this);
        input.setText(value);
        input.setSelectAllOnFocus(true);
        input.setInputType(InputType.TYPE_CLASS_TEXT | InputType.TYPE_TEXT_FLAG_MULTI_LINE);
        input.setMaxLines(6);
        LinearLayout box = new LinearLayout(this);
        box.setPadding(dp(20), dp(8), dp(20), 0);
        box.addView(input, new LinearLayout.LayoutParams(LinearLayout.LayoutParams.MATCH_PARENT, LinearLayout.LayoutParams.WRAP_CONTENT));
        AlertDialog dlg = new AlertDialog.Builder(this)
                .setTitle("Hücre " + ref)
                .setMessage("Formül için = ile başlayın (ör. =TOPLA yerine =SUM(A1:A5))")
                .setView(box)
                .setPositiveButton("Tamam", (d, w) -> web.evaluateJavascript(
                        "window.onCellEdited(" + jsString(ref) + "," + jsString(input.getText().toString()) + ")", null))
                .setNeutralButton("Temizle", (d, w) -> web.evaluateJavascript(
                        "window.onCellEdited(" + jsString(ref) + ",\"\")", null))
                .setNegativeButton("İptal", null)
                .create();
        dlg.setOnShowListener(d -> {
            input.requestFocus();
            dlg.getWindow().setSoftInputMode(android.view.WindowManager.LayoutParams.SOFT_INPUT_STATE_VISIBLE);
        });
        dlg.show();
    }

    private void askSave(byte[] bytes, String suggested, String mime) {
        pendingSave = bytes;
        if ("application/pdf".equals(mime) || mime.contains("wordprocessingml") || mime.contains("ms-word")) {
            createNew(suggested, mime);
            return;
        }
        new AlertDialog.Builder(this)
                .setTitle("Kaydet")
                .setMessage(isSheet() ? "Not: Değerler ve formüller korunur; hücre renkleri ve yazı biçimleri kaybolabilir."
                        : "Dosyanın düzeni, resimleri ve biçimleri korunur; yalnızca değiştirdiğiniz metinler yazılır.")
                .setPositiveButton("Orijinalin üzerine yaz", (d, w) -> {
                    if (fileUri != null) writeTo(Uri.parse(fileUri), "wt");
                })
                .setNeutralButton("Yeni dosya olarak", (d, w) -> createNew(suggested, mime))
                .setNegativeButton("İptal", null)
                .show();
    }

    private void createNew(String suggested, String mime) {
        Intent i = new Intent(Intent.ACTION_CREATE_DOCUMENT);
        i.addCategory(Intent.CATEGORY_OPENABLE);
        i.setType(mime);
        i.putExtra(Intent.EXTRA_TITLE, suggested);
        startActivityForResult(i, SAVE_FILE);
    }

    private void writeTo(Uri uri, String mode) {
        final byte[] bytes = pendingSave;
        if (bytes == null) return;
        new Thread(() -> {
            String err = null;
            try (OutputStream out = getContentResolver().openOutputStream(uri, mode)) {
                if (out == null) throw new Exception("yazılamadı");
                out.write(bytes);
            } catch (Throwable t) {
                err = t.getMessage() == null ? t.toString() : t.getMessage();
            }
            final String e = err;
            runOnUiThread(() -> {
                if (e != null) {
                    Toast.makeText(this, "Bu konuma kaydedilemedi. \"Yeni dosya olarak\" kaydetmeyi deneyin.", Toast.LENGTH_LONG).show();
                    return;
                }
                pendingSave = null;
                dirty = false;
                if ("w".equals(mode)) {
                    fileUriObj = uri;
                    fileUri = uri.toString();
                    String n = queryName(uri);
                    fileName = n;
                    titleView.setText(n);
                    web.evaluateJavascript("window.onSaved && window.onSaved(" + jsString(fileUri) + "," + jsString(n) + ")", null);
                } else {
                    web.evaluateJavascript("window.onSaved && window.onSaved()", null);
                }
                updateEditBtn();
                Toast.makeText(this, "Kaydedildi", Toast.LENGTH_SHORT).show();
            });
        }).start();
    }

    /* ---------- JS köprüsü ---------- */
    private class Bridge {
        @JavascriptInterface public void pickFile() { runOnUiThread(MainActivity.this::pickFile); }
        @JavascriptInterface public void openUri(String uri) { runOnUiThread(() -> loadUri(Uri.parse(uri))); }
        @JavascriptInterface public String getName() { return fileName; }
        @JavascriptInterface public String getUri() { return fileUri; }
        @JavascriptInterface public boolean isNight() { return night(); }
        @JavascriptInterface public String thumbFor(String uri) { return md5(uri) + ".jpg"; }

        @JavascriptInterface public void deleteThumb(String uri) {
            try { new File(thumbDir(), md5(uri) + ".jpg").delete(); } catch (Throwable ignored) { }
        }

        @JavascriptInterface public void setPage(String text) { runOnUiThread(() -> pageCounter.setText(text)); }
        @JavascriptInterface public void setSearchCount(String text) { runOnUiThread(() -> searchCount.setText(text)); }

        @JavascriptInterface public void setFeatures(boolean present, boolean outline) {
            runOnUiThread(() -> {
                presentBtn.setVisibility(present ? View.VISIBLE : View.GONE);
                outlineBtn.setAlpha(outline ? 1f : 0.35f);
            });
        }

        @JavascriptInterface public void rendered() { ui.postDelayed(MainActivity.this::captureThumb, 600); }
        @JavascriptInterface public void doPrint() { runOnUiThread(MainActivity.this::doPrint); }
        @JavascriptInterface public void exitPresentation() { runOnUiThread(() -> { if (presenting) stopPresentation(); }); }

        @JavascriptInterface public void setEditable(boolean on) { runOnUiThread(() -> { editable = on; updateEditBtn(); }); }
        @JavascriptInterface public void setDirty(boolean on) { runOnUiThread(() -> { dirty = on; updateEditBtn(); }); }
        @JavascriptInterface public void editCell(String ref, String value) { runOnUiThread(() -> showCellEditor(ref, value)); }
        @JavascriptInterface public void endEdit() { runOnUiThread(() -> { editMode = false; dirty = false; updateEditBtn(); }); }

        private byte[] copy;
        private int copied;
        @JavascriptInterface public boolean beginCopy(int length) {
            copy = null;
            copied = 0;
            if (length <= 0 || length > 160 * 1024 * 1024) return false;
            try { copy = new byte[length]; return true; }
            catch (OutOfMemoryError ignored) { return false; }
        }
        @JavascriptInterface public boolean appendCopy(String data) {
            if (copy == null || data.length() > 32768) return false;
            byte[] part = Base64.decode(data, Base64.DEFAULT);
            if (part.length > copy.length - copied) return false;
            System.arraycopy(part, 0, copy, copied, part.length);
            copied += part.length;
            return true;
        }
        @JavascriptInterface public boolean finishCopy(String suggested, String mime) {
            if (copy == null || copied != copy.length) return false;
            final byte[] result = copy;
            copy = null;
            runOnUiThread(() -> askSave(result, suggested, mime));
            return true;
        }
        @JavascriptInterface public void saveFile(String b64, String suggested, String mime) {
            byte[] bytes = Base64.decode(b64, Base64.DEFAULT);
            runOnUiThread(() -> askSave(bytes, suggested, mime));
        }
    }
}
