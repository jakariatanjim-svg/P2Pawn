package io.github.jakariatanjim_svg.p2pawn;

import android.content.Context;
import android.util.Log;

import org.json.JSONArray;
import org.json.JSONException;
import org.json.JSONObject;

import java.io.File;
import java.io.FileOutputStream;
import java.io.IOException;
import java.io.InputStream;
import java.io.OutputStream;
import java.net.HttpURLConnection;
import java.net.URL;

/**
 * Keeps the optional MAIA model: which version is installed, where it lives,
 * and the download that installs the next one. The page serves the model's
 * files itself, so nothing here opens a port or answers a request.
 *
 * MAIA lives in this app's own files directory, one folder per version. A new
 * download lands in a temporary folder first; only a complete set replaces the
 * old version, and every older version folder is then deleted — this app's
 * MAIA storage only, never anything else.
 */
final class EngineStore {
    /** Sends a message back to the web app on the engine channel. */
    interface Sink {
        void onEvent(JSONObject message);
    }

    /** Files the downloaded MAIA worker needs beside it in its folder. */
    private static final String[] MAIA_REQUIRED = {
        "maia-worker.mjs",
        "encoding.mjs",
        "maia3-5m.onnx",
        "ort.wasm.min.mjs",
        "ort-wasm-simd-threaded.mjs",
        "ort-wasm-simd-threaded.wasm"
    };

    private final Context context;
    private final File maiaRoot;
    private volatile boolean closed;
    private boolean busy;
    private Sink sink;

    EngineStore(Context context) {
        this.context = context;
        maiaRoot = new File(context.getFilesDir(), "engine/maia");
        // Older builds could download a second, much larger engine; nothing
        // reads it any more, so that folder is cleared once. It happens on its
        // own thread: a big folder takes a moment, and this runs while the first
        // screen is being drawn.
        Thread tidy = new Thread(() -> deleteTree(new File(context.getFilesDir(), "engine/full")),
                "p2pawn-engine-tidy");
        tidy.setDaemon(true);
        tidy.start();
    }

    void setSink(Sink sink) {
        this.sink = sink;
    }

    void close() {
        closed = true;
    }

    // ---------------- the downloaded MAIA model

    /** Where the downloaded MAIA files are, for the page's own origin. */
    File maiaFolder() {
        return activeMaiaDir();
    }

    String installedMaiaVersion() {
        File active = activeMaiaDir();
        return active == null ? "" : active.getName();
    }

    void deleteMaiaInstalled() {
        File active = activeMaiaDir();
        if (active != null) deleteTree(active);
    }

    void downloadMaia(String filesJson, String version, long total) {
        synchronized (this) {
            if (busy || closed) return;
            busy = true;
        }
        Thread thread = new Thread(() -> downloadMaiaNow(filesJson, version, total), "p2pawn-maia-download");
        thread.setDaemon(true);
        thread.start();
    }

    private void downloadMaiaNow(String filesJson, String version, long total) {
        File incoming = new File(maiaRoot, ".incoming");
        try {
            if (!validMaiaVersion(version)) throw new IOException("Bad MAIA version");
            JSONArray array = new JSONArray(filesJson);
            java.util.List<String[]> files = new java.util.ArrayList<>();
            java.util.Set<String> names = new java.util.HashSet<>();
            for (int i = 0; i < array.length(); i++) {
                JSONObject entry = array.getJSONObject(i);
                String name = entry.getString("name");
                String url = entry.getString("url");
                if (!name.matches("[A-Za-z0-9._-]+") || name.contains("..") || !isGithub(url)) {
                    throw new IOException("Bad MAIA file");
                }
                files.add(new String[] {name, url});
                names.add(name);
            }
            for (String required : MAIA_REQUIRED) {
                if (!names.contains(required)) throw new IOException("MAIA file set incomplete");
            }
            deleteTree(incoming);
            if (!incoming.mkdirs() && !incoming.isDirectory()) throw new IOException("Cannot create MAIA folder");
            long done = 0;
            for (String[] file : files) {
                File part = new File(incoming, file[0] + ".part");
                done = downloadTo(file[1], part, done, total);
                if (!part.renameTo(new File(incoming, file[0]))) throw new IOException("Cannot save MAIA file");
            }
            File target = new File(maiaRoot, version);
            if (target.exists()) deleteTree(target);
            if (!incoming.renameTo(target)) throw new IOException("Cannot install MAIA");
            File[] folders = maiaRoot.listFiles();
            if (folders != null) {
                for (File folder : folders) {
                    if (folder.isDirectory() && !folder.getName().equals(version)) deleteTree(folder);
                }
            }
            report("done", 100, version, "maia");
        } catch (Exception e) {
            Log.w(MainActivity.TAG, "MAIA download failed", e);
            deleteTree(incoming);
            report("error", 0, version, "maia");
        } finally {
            synchronized (this) {
                busy = false;
            }
        }
    }

    private File activeMaiaDir() {
        File[] folders = maiaRoot.listFiles();
        if (folders == null) return null;
        File best = null;
        for (File folder : folders) {
            if (!folder.isDirectory() || !validMaiaVersion(folder.getName())) continue;
            if (completeMaia(folder) && (best == null || compareMaia(folder.getName(), best.getName()) > 0)) {
                best = folder;
            }
        }
        return best;
    }

    private static boolean completeMaia(File folder) {
        for (String name : MAIA_REQUIRED) {
            if (!new File(folder, name).isFile()) return false;
        }
        return true;
    }

    private static boolean validMaiaVersion(String version) {
        return version != null && version.matches("[A-Za-z0-9][A-Za-z0-9._-]*") && !version.contains("..");
    }

    private static int compareMaia(String a, String b) {
        String[] left = a.replaceFirst("^v", "").split("\\.");
        String[] right = b.replaceFirst("^v", "").split("\\.");
        int length = Math.max(left.length, right.length);
        for (int i = 0; i < length; i++) {
            int x = i < left.length ? parseSegment(left[i]) : 0;
            int y = i < right.length ? parseSegment(right[i]) : 0;
            if (x != y) return x - y;
        }
        return a.compareTo(b);
    }

    private static int parseSegment(String segment) {
        try {
            return Integer.parseInt(segment);
        } catch (NumberFormatException e) {
            return 0;
        }
    }

    private long downloadTo(String url, File part, long doneSoFar, long total) throws IOException {
        HttpURLConnection connection = (HttpURLConnection) new URL(url).openConnection();
        Tls.apply(context, connection);
        connection.setConnectTimeout(15000);
        connection.setReadTimeout(30000);
        connection.setInstanceFollowRedirects(true);
        try {
            if (connection.getResponseCode() != 200) {
                throw new IOException("HTTP " + connection.getResponseCode());
            }
            long length = connection.getContentLength();
            long done = doneSoFar;
            int shown = -1;
            try (InputStream in = connection.getInputStream(); OutputStream out = new FileOutputStream(part)) {
                byte[] buffer = new byte[16384];
                for (int n; (n = in.read(buffer)) > 0; ) {
                    out.write(buffer, 0, n);
                    done += n;
                    int percent;
                    if (total > 0) percent = (int) (done * 100 / total);
                    else if (length > 0) {
                        int filePercent = (int) ((done - doneSoFar) * 100 / length);
                        percent = doneSoFar > 0 ? 50 + filePercent / 2 : filePercent / 2;
                    } else percent = doneSoFar > 0 ? 75 : 25;
                    if (percent != shown && percent < 100) {
                        shown = percent;
                        report("progress", percent, "", "maia");
                    }
                }
            }
            return done;
        } finally {
            connection.disconnect();
        }
    }

    private void report(String type, int percent, String version, String kind) {
        Sink current = sink;
        if (current == null) return;
        try {
            current.onEvent(
                    new JSONObject()
                            .put("type", type)
                            .put("percent", percent)
                            .put("version", version)
                            .put("engine", kind));
        } catch (JSONException impossible) {
            throw new AssertionError(impossible);
        }
    }

    private static boolean isGithub(String url) {
        try {
            URL parsed = new URL(url);
            return "https".equals(parsed.getProtocol()) && "github.com".equals(parsed.getHost());
        } catch (IOException e) {
            return false;
        }
    }

    private static void deleteTree(File file) {
        if (file == null || !file.exists()) return;
        File[] children = file.listFiles();
        if (children != null) for (File child : children) deleteTree(child);
        file.delete();
    }
}
