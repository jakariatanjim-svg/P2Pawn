package io.github.jakariatanjim_svg.p2pawn;

import android.Manifest;
import android.content.ActivityNotFoundException;
import android.content.ClipData;
import android.content.ClipboardManager;
import android.content.Context;
import android.content.Intent;
import android.net.Uri;
import android.view.WindowManager;
import android.webkit.JavascriptInterface;
import android.webkit.WebView;
import android.widget.Toast;

import org.json.JSONException;
import org.json.JSONObject;

/**
 * What the web app can ask the phone to do (see web/src/app/platform.ts).
 * WebView calls these methods off the main thread.
 */
final class Bridge {
    /** Sends a message back to the web app on one channel. */
    interface Sink {
        void send(JSONObject message);
    }

    private final MainActivity activity;
    private final WebView web;
    private final Http http;
    private final LocalLink local;
    private final Updater updater;
    private final EngineServer engines;
    private volatile boolean destroyed;

    Bridge(MainActivity activity, WebView web, EngineServer engines) {
        this.activity = activity;
        this.web = web;
        this.engines = engines;
        if (engines != null) engines.setSink(message -> emit("engine", message));
        http = new Http(activity, message -> emit("http", message));
        local = new LocalLink(activity, message -> emit("local", message));
        updater = new Updater(activity.getApplicationContext(), message -> emit("update", message));
    }

    private void emit(String channel, JSONObject message) {
        // U+2028 and U+2029 are fine in JSON but end a line in older JavaScript.
        String json = message.toString()
                .replace(String.valueOf((char) 0x2028), "\\u2028")
                .replace(String.valueOf((char) 0x2029), "\\u2029");
        String script = "window.__p2pawnEvent&&window.__p2pawnEvent(" + JSONObject.quote(channel) + "," + json + ")";
        activity.runOnUiThread(() -> {
            if (!destroyed) web.evaluateJavascript(script, null);
        });
    }

    void opened(String url) {
        try {
            emit("open", new JSONObject().put("url", url));
        } catch (JSONException impossible) {
            throw new AssertionError(impossible);
        }
    }

    void destroy() {
        destroyed = true;
        http.cancelAll();
        local.stop();
        updater.detach();
    }

    @JavascriptInterface
    public void keepScreenOn(boolean on) {
        activity.runOnUiThread(() -> {
            if (on) activity.getWindow().addFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON);
            else activity.getWindow().clearFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON);
        });
    }

    @JavascriptInterface
    public void copy(String text) {
        activity.runOnUiThread(() -> {
            ClipboardManager clipboard = (ClipboardManager) activity.getSystemService(Context.CLIPBOARD_SERVICE);
            clipboard.setPrimaryClip(ClipData.newPlainText("P2Pawn", text));
        });
    }

    @JavascriptInterface
    public void share(String text) {
        Intent send = new Intent(Intent.ACTION_SEND).setType("text/plain").putExtra(Intent.EXTRA_TEXT, text);
        activity.runOnUiThread(() -> activity.startActivity(Intent.createChooser(send, null)));
    }

    @JavascriptInterface
    public void openUrl(String url) {
        Uri uri = Uri.parse(url);
        String scheme = uri.getScheme();
        // Web links go to the browser, market links to the store app.
        if (!"https".equals(scheme) && !"http".equals(scheme) && !"market".equals(scheme)) return;
        activity.runOnUiThread(() -> {
            try {
                activity.startActivity(new Intent(Intent.ACTION_VIEW, uri));
            } catch (ActivityNotFoundException e) {
                // A phone without the store still gets the page in a browser.
                if ("market".equals(scheme)) {
                    String id = uri.getQueryParameter("id");
                    if (id != null) {
                        try {
                            activity.startActivity(new Intent(Intent.ACTION_VIEW,
                                    Uri.parse("https://play.google.com/store/apps/details?id=" + id)));
                            return;
                        } catch (ActivityNotFoundException ignored) {
                            // Nothing on this phone can open it.
                        }
                    }
                }
                Toast.makeText(activity, "No web browser found", Toast.LENGTH_LONG).show();
            }
        });
    }

    @JavascriptInterface
    public void setSeasonIcon(String season) {
        SeasonIcon.show(activity.getApplicationContext(), season);
    }

    @JavascriptInterface
    public String takeLaunchUrl() {
        return activity.takeLaunchUrl();
    }

    // The public key for a Nostr secret, for phones whose WebView is too old to
    // run the signing library. Same key the library gives on newer phones.
    @JavascriptInterface
    public String xOnlyPublicKey(String secretHex) {
        try {
            return Secp256k1.xOnly(secretHex);
        } catch (RuntimeException error) {
            return "";
        }
    }

    // Where the Stockfish worker files are served from on this phone.
    @JavascriptInterface
    public String engineUrl() {
        return activity.engineUrl();
    }

    // The downloaded full engine on this phone, if any, as JSON.
    @JavascriptInterface
    public String installedEngine() {
        try {
            return new JSONObject()
                    .put("version", activity.engineVersion())
                    .put("file", activity.engineFile())
                    .toString();
        } catch (JSONException impossible) {
            throw new AssertionError(impossible);
        }
    }

    @JavascriptInterface
    public void downloadEngine(String jsUrl, String wasmUrl, String jsName, String wasmName, String version, long total) {
        if (engines != null) engines.download(jsUrl, wasmUrl, jsName, wasmName, version, total);
    }

    @JavascriptInterface
    public void deleteEngine() {
        if (engines != null) engines.deleteInstalled();
    }

    // The downloaded MAIA engine on this phone, if any, as JSON.
    @JavascriptInterface
    public String installedMaia() {
        try {
            return new JSONObject().put("version", activity.maiaVersion()).toString();
        } catch (JSONException impossible) {
            throw new AssertionError(impossible);
        }
    }

    @JavascriptInterface
    public void downloadMaia(String filesJson, String version, long total) {
        if (engines != null) engines.downloadMaia(filesJson, version, total);
    }

    @JavascriptInterface
    public void deleteMaia() {
        if (engines != null) engines.deleteMaiaInstalled();
    }

    @JavascriptInterface
    public void httpRequest(int id, String method, String url, String headers, String body, boolean stream) {
        http.start(id, method, url, headers, body, stream);
    }

    @JavascriptInterface
    public void httpCancel(int id) {
        http.cancel(id);
    }

    @JavascriptInterface
    public void localHost(String kind, String name) {
        activity.runOnUiThread(() -> local.host(kind, name));
    }

    @JavascriptInterface
    public void localScan(String kind) {
        activity.runOnUiThread(() -> local.scan(kind));
    }

    @JavascriptInterface
    public void localJoin(String kind, String id) {
        activity.runOnUiThread(() -> local.join(kind, id));
    }

    @JavascriptInterface
    public void localSend(String line) {
        local.send(line);
    }

    @JavascriptInterface
    public void localStop() {
        activity.runOnUiThread(local::stop);
    }

    @JavascriptInterface
    public void requestMicrophone() {
        activity.runOnUiThread(() -> activity.withPermission(Manifest.permission.RECORD_AUDIO,
                () -> emitMic(true), () -> emitMic(false)));
    }

    private void emitMic(boolean granted) {
        try {
            emit("mic", new JSONObject().put("granted", granted));
        } catch (JSONException impossible) {
            throw new AssertionError(impossible);
        }
    }

    @JavascriptInterface
    public void installUpdate(String url) {
        updater.install(url);
    }
}
