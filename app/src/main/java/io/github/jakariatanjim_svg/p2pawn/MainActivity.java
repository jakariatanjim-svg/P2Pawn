package io.github.jakariatanjim_svg.p2pawn;

import android.annotation.SuppressLint;
import android.app.Activity;
import android.bluetooth.BluetoothAdapter;
import android.content.Intent;
import android.content.SharedPreferences;
import android.content.pm.ApplicationInfo;
import android.content.pm.PackageManager;
import android.graphics.Color;
import android.graphics.Insets;
import android.net.Uri;
import android.os.Build;
import android.os.Bundle;
import android.util.Log;
import android.util.SparseArray;
import android.view.WindowInsets;
import android.Manifest;
import android.webkit.ConsoleMessage;
import android.webkit.PermissionRequest;
import android.webkit.WebChromeClient;
import android.webkit.WebResourceError;
import android.webkit.WebResourceRequest;
import android.webkit.WebResourceResponse;
import android.webkit.WebSettings;
import android.webkit.WebView;
import android.webkit.WebViewClient;
import android.widget.FrameLayout;
import android.window.OnBackInvokedDispatcher;

import java.io.ByteArrayInputStream;
import java.io.File;
import java.io.FileInputStream;
import java.io.IOException;
import java.io.InputStream;
import java.util.Calendar;
import java.util.HashMap;
import java.util.Map;

/** The app is one WebView showing assets/web, built from the web/ folder. */
public class MainActivity extends Activity {
    static final String TAG = "P2Pawn";
    /**
     * The page is served from the app's own https address rather than from a
     * file. A file page has the origin "null", and a Web Worker cannot be built
     * from that origin at all, which is why neither engine ever started on a
     * phone. On this address the page, the engine worker and MAIA all share one
     * origin, so the worker is an ordinary same-origin script.
     *
     * Nothing leaves the phone: every request to this address is answered from
     * the APK's own assets or from this app's own files (shouldInterceptRequest).
     */
    private static final String ORIGIN_HOST = "appassets.androidplatform.net";
    private static final String ORIGIN = "https://" + ORIGIN_HOST + "/";
    private static final String PAGE = ORIGIN + "index.html";
    /** The same page straight from the APK, if the https address fails. */
    private static final String FALLBACK = "file:///android_asset/web/index.html";
    /** The old page address, opened once to hand over what the app had saved. */
    private static final String MIGRATE = "file:///android_asset/migrate.html";
    private static final String PREFS = "p2pawn-shell";
    private static final String STORAGE_MOVED = "storage-moved";
    private static final String STORAGE_IMPORT = "storage-import";
    // The Lichess sign-in comes back to this scheme (reverse-domain notation).
    private static final String AUTH_SCHEME = "io.github.jakariatanjim-svg.p2pawn";
    private static final int ENABLE_BLUETOOTH = 1000;

    private final SparseArray<Runnable[]> permissionRequests = new SparseArray<>();
    private int nextRequest = 1;
    private Runnable[] afterBluetooth;
    private String launchUrl = "";
    private WebView web;
    private Bridge bridge;
    private EngineStore engines;

    @Override
    @SuppressWarnings("deprecation")
    protected void onCreate(Bundle state) {
        setTheme(splashTheme());
        super.onCreate(state);
        // The season's own dark ground behind the page, so the bright splash
        // hands over to it without a flash of neutral black.
        int ground = Color.parseColor(skyColour(seasonToday()));
        FrameLayout root = new FrameLayout(this);
        root.setBackgroundColor(ground);
        web = new WebView(this);
        web.setBackgroundColor(ground);
        web.setOverScrollMode(WebView.OVER_SCROLL_NEVER);
        // Drawn by the GPU, so board animations stay smooth on cheaper phones.
        web.setLayerType(WebView.LAYER_TYPE_HARDWARE, null);
        root.addView(web);
        setContentView(root);
        // Android 15 draws apps under the system bars; keep the page clear of them.
        if (Build.VERSION.SDK_INT >= 30) {
            root.setOnApplyWindowInsetsListener((view, insets) -> {
                Insets bars = insets.getInsets(WindowInsets.Type.systemBars()
                        | WindowInsets.Type.displayCutout() | WindowInsets.Type.ime());
                view.setPadding(bars.left, bars.top, bars.right, bars.bottom);
                return WindowInsets.CONSUMED;
            });
        }

        WebSettings settings = web.getSettings();
        settings.setJavaScriptEnabled(true);
        settings.setDomStorageEnabled(true);
        settings.setAllowFileAccess(false); // assets stay readable
        settings.setAllowContentAccess(false);
        settings.setMediaPlaybackRequiresUserGesture(false);
        // The page and every engine file are answered by this app on one
        // address, so nothing here is mixed content and nothing is remote.
        engines = new EngineStore(getApplicationContext());
        bridge = new Bridge(this, web, engines);
        web.addJavascriptInterface(bridge, "P2PawnNative");
        web.setWebViewClient(new WebViewClient() {
            // Only the bundled app may use the bridge; anything else opens in a browser.
            @Override
            public boolean shouldOverrideUrlLoading(WebView view, String url) {
                if (url.startsWith(ORIGIN)) return false;
                bridge.openUrl(url);
                return true;
            }

            // Every request for the app's address is answered here, from the APK
            // or from this app's own files — never from the network.
            @Override
            public WebResourceResponse shouldInterceptRequest(WebView view, WebResourceRequest request) {
                return answer(request.getUrl());
            }

            // If the app's own address cannot be answered for any reason, the
            // app still opens: the same page loads from the APK by file. The
            // engines need the https address, so this is a last resort only.
            @Override
            public void onReceivedError(WebView view, WebResourceRequest request, WebResourceError error) {
                if (!request.isForMainFrame()) return;
                String url = request.getUrl() == null ? "" : request.getUrl().toString();
                if (!url.startsWith(ORIGIN)) return;
                // getDescription reads only on 23 and up, the same age as this
                // callback: Android 5 and 6 reach the older form below instead.
                String why = Build.VERSION.SDK_INT >= 23 ? String.valueOf(error.getDescription()) : "";
                Log.w(TAG, "The app address failed, loading the page from the APK: " + why);
                bridge.log("page", "the app address failed, loading the page from the APK: " + why);
                view.loadUrl(FALLBACK);
            }

            // Android 5 and 6 report a failed page here, and need the same answer,
            // or the app is blank for them when the app address cannot be served.
            @SuppressWarnings("deprecation")
            @Override
            public void onReceivedError(WebView view, int code, String description, String failing) {
                if (failing == null || !failing.startsWith(ORIGIN)) return;
                Log.w(TAG, "The app address failed, loading the page from the APK: " + description);
                bridge.log("page", "the app address failed, loading the page from the APK: " + description);
                view.loadUrl(FALLBACK);
            }
        });
        web.setWebChromeClient(new WebChromeClient() {
            @Override
            public boolean onConsoleMessage(ConsoleMessage message) {
                Log.d(TAG, message.messageLevel() + " " + message.message() + " at "
                        + message.sourceId() + ":" + message.lineNumber());
                // The same line goes to the app's own log, which the player can
                // read and copy without a cable and a logcat.
                String where = message.sourceId() == null ? "" : message.sourceId().replaceAll("^.*/", "");
                bridge.log("console", message.messageLevel() + " " + message.message()
                        + (where.isEmpty() ? "" : " (" + where + ":" + message.lineNumber() + ")"));
                return true;
            }

            // Voice chat: grant the microphone only, and only once Android allows it.
            @Override
            public void onPermissionRequest(PermissionRequest request) {
                boolean audio = false;
                for (String resource : request.getResources()) {
                    if (PermissionRequest.RESOURCE_AUDIO_CAPTURE.equals(resource)) audio = true;
                }
                boolean allowed = Build.VERSION.SDK_INT < 23
                        || checkSelfPermission(Manifest.permission.RECORD_AUDIO)
                                == PackageManager.PERMISSION_GRANTED;
                if (audio && allowed) {
                    request.grant(new String[] {PermissionRequest.RESOURCE_AUDIO_CAPTURE});
                } else {
                    request.deny();
                }
            }
        });
        if ((getApplicationInfo().flags & ApplicationInfo.FLAG_DEBUGGABLE) != 0) {
            WebView.setWebContentsDebuggingEnabled(true);
        }
        if (Build.VERSION.SDK_INT >= 33) {
            getOnBackInvokedDispatcher().registerOnBackInvokedCallback(
                    OnBackInvokedDispatcher.PRIORITY_DEFAULT, this::goBack);
        }

        Uri data = getIntent().getData();
        if (data != null && AUTH_SCHEME.equals(data.getScheme())) launchUrl = data.toString();
        if (prefs().getBoolean(STORAGE_MOVED, false)) {
            web.loadUrl(PAGE);
        } else {
            // The old page address hands over what the app has saved, then opens
            // the app itself. If it cannot (an old WebView, a broken store), the
            // app opens anyway once the wait below runs out.
            web.loadUrl(MIGRATE);
            web.postDelayed(() -> {
                if (!prefs().getBoolean(STORAGE_MOVED, false)) {
                    prefs().edit().putBoolean(STORAGE_MOVED, true).apply();
                    web.loadUrl(PAGE);
                }
            }, 2000);
        }
    }

    /** The Lichess sign-in comes back here as io.github.jakariatanjim-svg.p2pawn://oauth?... */
    @Override
    protected void onNewIntent(Intent intent) {
        super.onNewIntent(intent);
        setIntent(intent);
        Uri data = intent.getData();
        if (data != null && AUTH_SCHEME.equals(data.getScheme())) bridge.opened(data.toString());
    }

    synchronized String takeLaunchUrl() {
        String url = launchUrl;
        launchUrl = "";
        return url;
    }

    /**
     * No separate engine address: Rodent lives in the APK and MAIA in this
     * app's files, and both are now answered on the page's own origin, so the
     * web app asks for "engine/rodent.js" and "maia/maia-worker.mjs" by
     * relative path. An absolute address was the bug — a worker built from
     * another origin, or from none, is refused outright.
     */
    String engineUrl() {
        return "";
    }

    String maiaVersion() {
        return engines == null ? "" : engines.installedMaiaVersion();
    }

    // ---------------- the app's own address

    private SharedPreferences prefs() {
        return getSharedPreferences(PREFS, MODE_PRIVATE);
    }

    /** Keeps what the old page had saved, then opens the app on its own address. */
    void keepStorage(String json) {
        prefs().edit().putString(STORAGE_IMPORT, json).putBoolean(STORAGE_MOVED, true).apply();
        runOnUiThread(() -> web.loadUrl(PAGE));
    }

    /** The saved store, once; empty afterwards, so it is imported a single time. */
    String takeStorageImport() {
        SharedPreferences prefs = prefs();
        String json = prefs.getString(STORAGE_IMPORT, "");
        if (json == null || json.isEmpty()) return "";
        prefs.edit().remove(STORAGE_IMPORT).apply();
        return json;
    }

    /** One request for the app's address, answered from inside the APK. */
    private WebResourceResponse answer(Uri url) {
        if (!ORIGIN_HOST.equals(url.getHost())) return null;
        String path = url.getPath() == null ? "/" : url.getPath();
        if (path.contains("..")) return missing();
        try {
            if ("/".equals(path) || "/index.html".equals(path)) {
                return assetFile("web/index.html", "text/html");
            }
            if (path.startsWith("/maia/")) return maiaFile(path.substring("/maia/".length()));
            return assetFile("web" + path, mimeOf(path));
        } catch (IOException error) {
            return missing();
        }
    }

    private WebResourceResponse assetFile(String name, String type) throws IOException {
        // The whole file is read here rather than handed over as the APK's own
        // stream: an asset that aapt stored compressed reports no length, and a
        // page answered without a length arrives cut short or empty — which is
        // how a 975 KB app.js came back as no script at all on a phone while it
        // ran perfectly everywhere else. Reading it first and stating the length
        // leaves the WebView nothing to guess.
        byte[] bytes;
        try (InputStream in = getAssets().open(name)) {
            java.io.ByteArrayOutputStream out = new java.io.ByteArrayOutputStream(Math.max(1024, in.available()));
            byte[] chunk = new byte[16 * 1024];
            int read;
            while ((read = in.read(chunk)) != -1) out.write(chunk, 0, read);
            bytes = out.toByteArray();
        }
        // The page is cross-origin isolated so the model engine may use threads;
        // the header is harmless on every other file.
        Map<String, String> headers = new HashMap<>();
        headers.put("Cross-Origin-Opener-Policy", "same-origin");
        headers.put("Cross-Origin-Embedder-Policy", "require-corp");
        headers.put("Cross-Origin-Resource-Policy", "same-origin");
        headers.put("Cache-Control", "no-store");
        headers.put("Content-Length", Integer.toString(bytes.length));
        return new WebResourceResponse(type, "utf-8", 200, "OK", headers, new ByteArrayInputStream(bytes));
    }

    /** A downloaded MAIA file, from this app's own folder for the active version. */
    private WebResourceResponse maiaFile(String name) throws IOException {
        File dir = engines == null ? null : engines.maiaFolder();
        if (dir == null || name.isEmpty() || name.contains("/")) return missing();
        File file = new File(dir, name);
        if (!file.isFile()) return missing();
        // The same isolation the engine's own files get: MAIA's model runs on
        // threads, and a worker that is not itself cross-origin isolated has
        // no SharedArrayBuffer to run them on.
        Map<String, String> headers = new HashMap<>();
        headers.put("Cross-Origin-Opener-Policy", "same-origin");
        headers.put("Cross-Origin-Embedder-Policy", "require-corp");
        headers.put("Cross-Origin-Resource-Policy", "same-origin");
        headers.put("Cache-Control", "no-store");
        // A model file is tens of megabytes; without its length the WebWorker
        // that loads it fails before it starts, the same way the bundle did.
        headers.put("Content-Length", Long.toString(file.length()));
        String type = mimeOf(name);
        return new WebResourceResponse(type, isText(type) ? "utf-8" : null, 200, "OK", headers,
                new FileInputStream(file));
    }

    /** Whether a type is read as characters rather than as bytes. */
    private static boolean isText(String mime) {
        return mime.startsWith("text/") || "application/json".equals(mime) || "image/svg+xml".equals(mime);
    }

    private static WebResourceResponse missing() {
        return new WebResourceResponse("text/plain", "utf-8", 404, "Not Found", new HashMap<>(),
                new ByteArrayInputStream(new byte[0]));
    }

    /**
     * The bare type, never with "; charset=utf-8" and never with anything else
     * after it: the charset belongs in the encoding argument of the response.
     * A type carrying a charset is not a type the WebView knows, and it answered
     * by printing the page as plain text — the app opened to its own source.
     */
    private static String mimeOf(String name) {
        String lower = name.toLowerCase(java.util.Locale.ROOT);
        if (lower.endsWith(".html")) return "text/html";
        if (lower.endsWith(".js") || lower.endsWith(".mjs")) return "text/javascript";
        if (lower.endsWith(".css")) return "text/css";
        if (lower.endsWith(".json")) return "application/json";
        if (lower.endsWith(".svg")) return "image/svg+xml";
        if (lower.endsWith(".png")) return "image/png";
        if (lower.endsWith(".webp")) return "image/webp";
        if (lower.endsWith(".jpg") || lower.endsWith(".jpeg")) return "image/jpeg";
        if (lower.endsWith(".woff2")) return "font/woff2";
        if (lower.endsWith(".woff")) return "font/woff";
        if (lower.endsWith(".ttf")) return "font/ttf";
        if (lower.endsWith(".wasm")) return "application/wasm";
        if (lower.endsWith(".txt")) return "text/plain";
        return "application/octet-stream";
    }

    /**
     * The season of the phone's own date, by the revised Bangla calendar: the
     * same six seasons, with the same boundaries, that web/src/app/season.ts
     * uses. Splash and app therefore never disagree about the month.
     */
    private static String seasonToday() {
        Calendar now = Calendar.getInstance();
        int today = (now.get(Calendar.MONTH) + 1) * 100 + now.get(Calendar.DAY_OF_MONTH);
        if (today >= 1216 || today < 214) return "winter"; // 16 Dec – 13 Feb
        if (today < 414) return "spring"; // 14 Feb – 13 Apr
        if (today < 615) return "summer"; // 14 Apr – 14 Jun
        if (today < 816) return "monsoon"; // 15 Jun – 15 Aug
        if (today < 1017) return "autumn"; // 16 Aug – 16 Oct
        return "late-autumn"; // 17 Oct – 15 Dec
    }

    /** The dark ground each season tints its pages with (web/src/app/season.ts). */
    private static String skyColour(String season) {
        if ("summer".equals(season)) return "#3b2018";
        if ("monsoon".equals(season)) return "#132c37";
        if ("autumn".equals(season)) return "#172d4a";
        if ("late-autumn".equals(season)) return "#36270f";
        if ("spring".equals(season)) return "#35202a";
        return "#1c2f43"; // winter
    }

    /**
     * The splash shown while the app starts. It follows today's date, not the
     * season the launcher icon was last set to: the icon can only change while
     * the app is running, so a season that turned over in between used to leave
     * the splash showing the old one.
     */
    private int splashTheme() {
        String season = seasonToday();
        if ("summer".equals(season)) return R.style.AppTheme_SplashSummer;
        if ("monsoon".equals(season)) return R.style.AppTheme_SplashMonsoon;
        if ("autumn".equals(season)) return R.style.AppTheme_SplashAutumn;
        if ("late-autumn".equals(season)) return R.style.AppTheme_SplashLateAutumn;
        if ("winter".equals(season)) return R.style.AppTheme_SplashWinter;
        return R.style.AppTheme_SplashSpring;
    }

    private void goBack() {
        web.evaluateJavascript("!!(window.p2pawnBack && window.p2pawnBack())", handled -> {
            if (!"true".equals(handled)) moveTaskToBack(true);
        });
    }

    // Android 12 and older; newer ones use the callback registered in onCreate.
    @Override
    @SuppressLint("GestureBackNavigation")
    @SuppressWarnings("deprecation")
    public void onBackPressed() {
        goBack();
    }

    @Override
    protected void onDestroy() {
        if (engines != null) engines.close();
        bridge.destroy();
        ((FrameLayout) web.getParent()).removeView(web);
        web.destroy();
        super.onDestroy();
    }

    // ---------------- permissions and prompts

    /** Runs granted once the permission is held, asking for it first if needed. */
    void withPermission(String permission, Runnable granted, Runnable denied) {
        if (Build.VERSION.SDK_INT < 23 || checkSelfPermission(permission) == PackageManager.PERMISSION_GRANTED) {
            granted.run();
            return;
        }
        int code = nextRequest++;
        permissionRequests.put(code, new Runnable[] {granted, denied});
        requestPermissions(new String[] {permission}, code);
    }

    @Override
    public void onRequestPermissionsResult(int code, String[] permissions, int[] results) {
        Runnable[] actions = permissionRequests.get(code);
        if (actions == null) return;
        permissionRequests.remove(code);
        boolean ok = results.length > 0 && results[0] == PackageManager.PERMISSION_GRANTED;
        actions[ok ? 0 : 1].run();
    }

    // Only LocalLink calls this, after it has the Bluetooth permission.
    @SuppressLint("MissingPermission")
    @SuppressWarnings("deprecation")
    void enableBluetooth(Runnable enabled, Runnable refused) {
        afterBluetooth = new Runnable[] {enabled, refused};
        startActivityForResult(new Intent(BluetoothAdapter.ACTION_REQUEST_ENABLE), ENABLE_BLUETOOTH);
    }

    @Override
    protected void onActivityResult(int request, int result, Intent data) {
        if (request != ENABLE_BLUETOOTH || afterBluetooth == null) return;
        Runnable[] actions = afterBluetooth;
        afterBluetooth = null;
        actions[result == RESULT_OK ? 0 : 1].run();
    }
}
