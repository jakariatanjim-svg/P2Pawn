package io.github.jakariatanjim_svg.p2pawn;

import android.app.PendingIntent;
import android.content.Context;
import android.content.Intent;
import android.content.pm.PackageInstaller;
import android.net.Uri;
import android.os.Build;
import android.provider.Settings;
import android.util.Log;

import org.json.JSONException;
import org.json.JSONObject;

import java.io.File;
import java.io.FileInputStream;
import java.io.FileOutputStream;
import java.io.IOException;
import java.io.InputStream;
import java.io.OutputStream;
import java.net.HttpURLConnection;
import java.net.URL;

/**
 * Downloads a release APK from GitHub and hands it to Android's installer.
 * Android installs it only if it is signed with the same key as this app.
 */
final class Updater {
    private static Updater latest;

    private final Context context;
    private final Bridge.Sink sink;
    private String downloaded;
    private volatile boolean busy;

    Updater(Context context, Bridge.Sink sink) {
        this.context = context;
        this.sink = sink;
    }

    void install(String url) {
        Uri uri = Uri.parse(url);
        if (!"https".equals(uri.getScheme()) || !"github.com".equals(uri.getHost())) {
            report("error", 0);
            return;
        }
        if (busy) return;
        busy = true;
        latest = this;
        new Thread(() -> {
            try {
                File apk = new File(context.getCacheDir(), "update.apk");
                if (!url.equals(downloaded) || !apk.exists()) {
                    download(url, apk);
                    downloaded = url;
                }
                if (Build.VERSION.SDK_INT >= 26 && !context.getPackageManager().canRequestPackageInstalls()) {
                    report("permission", 0);
                    context.startActivity(new Intent(Settings.ACTION_MANAGE_UNKNOWN_APP_SOURCES,
                            Uri.parse("package:" + context.getPackageName())).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK));
                } else {
                    report("ready", 0);
                    commit(apk);
                }
            } catch (IOException | RuntimeException e) {
                Log.w(MainActivity.TAG, "Update failed", e);
                report("error", 0);
            } finally {
                busy = false;
            }
        }, "p2pawn-update").start();
    }

    private void download(String url, File apk) throws IOException {
        File partial = new File(apk.getPath() + ".part");
        HttpURLConnection connection = (HttpURLConnection) new URL(url).openConnection();
        Tls.apply(context, connection);
        connection.setConnectTimeout(15000);
        connection.setReadTimeout(30000);
        try {
            if (connection.getResponseCode() != 200) throw new IOException("HTTP " + connection.getResponseCode());
            long total = connection.getContentLength();
            try (InputStream in = connection.getInputStream(); OutputStream out = new FileOutputStream(partial)) {
                byte[] buffer = new byte[16384];
                long done = 0;
                int shown = -1;
                for (int n; (n = in.read(buffer)) > 0; ) {
                    out.write(buffer, 0, n);
                    done += n;
                    int percent = total > 0 ? (int) (done * 100 / total) : 0;
                    if (percent != shown) {
                        shown = percent;
                        report("progress", percent);
                    }
                }
            }
        } finally {
            connection.disconnect();
        }
        if (!partial.renameTo(apk)) throw new IOException("Could not save the update");
    }

    private void commit(File apk) throws IOException {
        PackageInstaller installer = context.getPackageManager().getPackageInstaller();
        PackageInstaller.SessionParams params =
                new PackageInstaller.SessionParams(PackageInstaller.SessionParams.MODE_FULL_INSTALL);
        params.setAppPackageName(context.getPackageName());
        int id = installer.createSession(params);
        try (PackageInstaller.Session session = installer.openSession(id)) {
            try (InputStream in = new FileInputStream(apk);
                    OutputStream out = session.openWrite("p2pawn.apk", 0, apk.length())) {
                byte[] buffer = new byte[16384];
                for (int n; (n = in.read(buffer)) > 0; ) out.write(buffer, 0, n);
                session.fsync(out);
            }
            int flags = PendingIntent.FLAG_UPDATE_CURRENT
                    | (Build.VERSION.SDK_INT >= 31 ? PendingIntent.FLAG_MUTABLE : 0);
            PendingIntent result =
                    PendingIntent.getBroadcast(context, id, new Intent(context, InstallReceiver.class), flags);
            session.commit(result.getIntentSender());
        }
    }

    private void report(String type, int percent) {
        try {
            sink.send(new JSONObject().put("type", type).put("percent", percent));
        } catch (JSONException impossible) {
            throw new AssertionError(impossible);
        }
    }

    /** The screen is closing: don't keep it alive. */
    void detach() {
        if (latest == this) latest = null;
    }

    /** The installer said no: offer the button again. */
    static void failed(boolean cancelledByUser) {
        if (latest != null) latest.report(cancelledByUser ? "ready" : "error", 0);
    }
}
