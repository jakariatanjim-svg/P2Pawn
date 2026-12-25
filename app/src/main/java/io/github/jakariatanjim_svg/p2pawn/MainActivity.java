package io.github.jakariatanjim_svg.p2pawn;

import android.annotation.SuppressLint;
import android.app.Activity;
import android.bluetooth.BluetoothAdapter;
import android.content.Intent;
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
import android.webkit.WebSettings;
import android.webkit.WebView;
import android.webkit.WebViewClient;
import android.widget.FrameLayout;
import android.window.OnBackInvokedDispatcher;

import java.io.IOException;
import java.util.Calendar;

/** The app is one WebView showing assets/web, built from the web/ folder. */
public class MainActivity extends Activity {
    static final String TAG = "P2Pawn";
    private static final String PAGE = "file:///android_asset/web/index.html";
    // The Lichess sign-in comes back to this scheme (reverse-domain notation).
    private static final String AUTH_SCHEME = "io.github.jakariatanjim-svg.p2pawn";
    private static final int ENABLE_BLUETOOTH = 1000;

    private final SparseArray<Runnable[]> permissionRequests = new SparseArray<>();
    private int nextRequest = 1;
    private Runnable[] afterBluetooth;
    private String launchUrl = "";
    private WebView web;
    private Bridge bridge;
    private EngineServer engines;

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
        // The Stockfish worker is served from this phone's loopback address
        // (EngineServer); the page itself stays on the file origin.
        settings.setMixedContentMode(WebSettings.MIXED_CONTENT_ALWAYS_ALLOW);

        try {
            engines = new EngineServer(getAssets(), getApplicationContext());
        } catch (IOException e) {
            Log.w(TAG, "Engine server unavailable", e);
        }
        bridge = new Bridge(this, web, engines);
        web.addJavascriptInterface(bridge, "P2PawnNative");
        web.setWebViewClient(new WebViewClient() {
            // Only the bundled app may use the bridge; anything else opens in a browser.
            @Override
            public boolean shouldOverrideUrlLoading(WebView view, String url) {
                if (url.startsWith("file:///android_asset/web/")) return false;
                bridge.openUrl(url);
                return true;
            }
        });
        web.setWebChromeClient(new WebChromeClient() {
            @Override
            public boolean onConsoleMessage(ConsoleMessage message) {
                Log.d(TAG, message.messageLevel() + " " + message.message() + " at "
                        + message.sourceId() + ":" + message.lineNumber());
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
        web.loadUrl(PAGE);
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

    String engineUrl() {
        return engines == null ? "" : engines.url();
    }

    String engineVersion() {
        return engines == null ? "" : engines.installedVersion();
    }

    String engineFile() {
        return engines == null ? "" : engines.installedFile();
    }

    String maiaVersion() {
        return engines == null ? "" : engines.installedMaiaVersion();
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
