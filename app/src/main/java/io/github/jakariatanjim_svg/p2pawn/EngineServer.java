package io.github.jakariatanjim_svg.p2pawn;

import android.content.Context;
import android.content.res.AssetManager;
import android.util.Log;

import org.json.JSONArray;
import org.json.JSONException;
import org.json.JSONObject;

import java.io.BufferedReader;
import java.io.ByteArrayOutputStream;
import java.io.File;
import java.io.FileInputStream;
import java.io.FileOutputStream;
import java.io.IOException;
import java.io.InputStream;
import java.io.InputStreamReader;
import java.io.OutputStream;
import java.net.HttpURLConnection;
import java.net.InetAddress;
import java.net.ServerSocket;
import java.net.Socket;
import java.net.URL;
import java.nio.charset.StandardCharsets;

/**
 * Serves the Stockfish worker files on the loopback address only, and
 * manages the optional downloaded full engine. The page comes from the
 * file origin, and a Web Worker cannot be constructed from that origin —
 * served over http from this same phone, with a wildcard CORS header, it
 * can. Nothing leaves the device: only loopback connections are accepted,
 * and only the fixed engine filenames (the built-in lite pair from the
 * app assets, or one downloaded full pair) are ever answered.
 *
 * Downloaded engines live in this app's own files directory, one folder
 * per version. A new download lands in a temporary folder first; only a
 * complete pair replaces the old version, and every older version folder
 * is then deleted — this app's engine storage only, never anything else.
 */
final class EngineServer {
    /** Sends a message back to the web app on the engine channel. */
    interface Sink {
        void onEvent(JSONObject message);
    }

    private static final String SCRIPT = "stockfish-19-lite-single.js";
    private static final String WASM = "stockfish-19-lite-single.wasm";
    private static final String RODENT_SCRIPT = "rodent.js";
    private static final String RODENT_WASM = "rodent.wasm";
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
    private final AssetManager assets;
    private final File root;
    private final File maiaRoot;
    private final ServerSocket server;
    private final int port;
    private volatile boolean closed;
    private boolean busy;
    private Sink sink;

    EngineServer(AssetManager assets, Context context) throws IOException {
        this.assets = assets;
        this.context = context;
        root = new File(context.getFilesDir(), "engine/full");
        maiaRoot = new File(context.getFilesDir(), "engine/maia");
        server = new ServerSocket(0, 50, InetAddress.getByName("127.0.0.1"));
        port = server.getLocalPort();
        Thread thread = new Thread(this::serve, "p2pawn-engine");
        thread.setDaemon(true);
        thread.start();
    }

    void setSink(Sink sink) {
        this.sink = sink;
    }

    String url() {
        return "http://127.0.0.1:" + port + "/";
    }

    void close() {
        closed = true;
        try {
            server.close();
        } catch (IOException ignored) {
            // Already closed; the loop exits on its own.
        }
    }

    // ---------------- the downloaded full engine

    String installedVersion() {
        File active = activeDir();
        return active == null ? "" : active.getName();
    }

    String installedFile() {
        File active = activeDir();
        File[] pair = active == null ? null : pair(active);
        return pair == null ? "" : pair[0].getName();
    }

    void deleteInstalled() {
        File active = activeDir();
        if (active != null) deleteTree(active);
    }

    void download(String jsUrl, String wasmUrl, String jsName, String wasmName, String version, long total) {
        synchronized (this) {
            if (busy || closed) return;
            busy = true;
        }
        Thread thread =
                new Thread(() -> downloadNow(jsUrl, wasmUrl, jsName, wasmName, version, total), "p2pawn-engine-download");
        thread.setDaemon(true);
        thread.start();
    }

    private void downloadNow(String jsUrl, String wasmUrl, String jsName, String wasmName, String version, long total) {
        File incoming = new File(root, ".incoming");
        try {
            if (!validVersion(version) || jsName.contains("/") || wasmName.contains("/")) {
                throw new IOException("Bad engine names");
            }
            if (!isGithub(jsUrl) || !isGithub(wasmUrl)) throw new IOException("Not a GitHub release");
            deleteTree(incoming);
            if (!incoming.mkdirs() && !incoming.isDirectory()) throw new IOException("Cannot create engine folder");
            File jsPart = new File(incoming, jsName + ".part");
            File wasmPart = new File(incoming, wasmName + ".part");
            long done = downloadTo(jsUrl, jsPart, 0, total);
            downloadTo(wasmUrl, wasmPart, done, total);
            if (!jsPart.renameTo(new File(incoming, jsName))) throw new IOException("Cannot save engine script");
            if (!wasmPart.renameTo(new File(incoming, wasmName))) throw new IOException("Cannot save engine data");
            File target = new File(root, version);
            if (target.exists()) deleteTree(target);
            if (!incoming.renameTo(target)) throw new IOException("Cannot install engine");
            File[] folders = root.listFiles();
            if (folders != null) {
                for (File folder : folders) {
                    if (folder.isDirectory() && !folder.getName().equals(version)) deleteTree(folder);
                }
            }
            report("done", 100, version);
        } catch (Exception e) {
            Log.w(MainActivity.TAG, "Engine download failed", e);
            deleteTree(incoming);
            report("error", 0, version);
        } finally {
            synchronized (this) {
                busy = false;
            }
        }
    }

    // ---------------- the downloaded MAIA engine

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
                done = downloadTo(file[1], part, done, total, "maia");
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
        return downloadTo(url, part, doneSoFar, total, "stockfish");
    }

    private long downloadTo(String url, File part, long doneSoFar, long total, String kind) throws IOException {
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
                        report("progress", percent, "", kind);
                    }
                }
            }
            return done;
        } finally {
            connection.disconnect();
        }
    }

    private void report(String type, int percent, String version) {
        report(type, percent, version, "stockfish");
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

    private File activeDir() {
        File[] folders = root.listFiles();
        if (folders == null) return null;
        File best = null;
        for (File folder : folders) {
            if (!folder.isDirectory() || !validVersion(folder.getName())) continue;
            if (pair(folder) != null && (best == null || compareVersions(folder.getName(), best.getName()) > 0)) {
                best = folder;
            }
        }
        return best;
    }

    /** The downloaded script+data pair in a version folder, or null if incomplete. */
    private static File[] pair(File folder) {
        File[] files = folder.listFiles();
        if (files == null) return null;
        for (File file : files) {
            String name = file.getName();
            if (name.endsWith("-single.js")) {
                File wasm = new File(folder, name.substring(0, name.length() - 3) + ".wasm");
                if (wasm.isFile()) return new File[] {file, wasm};
            }
        }
        return null;
    }

    private static boolean validVersion(String version) {
        return version != null && version.matches("[0-9]+(\\.[0-9]+)*");
    }

    private static int compareVersions(String a, String b) {
        String[] left = a.split("\\.");
        String[] right = b.split("\\.");
        int length = Math.max(left.length, right.length);
        for (int i = 0; i < length; i++) {
            int x = i < left.length ? Integer.parseInt(left[i]) : 0;
            int y = i < right.length ? Integer.parseInt(right[i]) : 0;
            if (x != y) return x - y;
        }
        return 0;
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

    // ---------------- serving the worker files

    private void serve() {
        while (!closed) {
            try {
                Socket socket = server.accept();
                Thread handler = new Thread(() -> handle(socket), "p2pawn-engine-client");
                handler.setDaemon(true);
                handler.start();
            } catch (IOException e) {
                if (!closed) Log.w(MainActivity.TAG, "Engine server stopped", e);
                return;
            }
        }
    }

    private void handle(Socket socket) {
        try (Socket client = socket) {
            BufferedReader reader =
                    new BufferedReader(new InputStreamReader(client.getInputStream(), StandardCharsets.UTF_8));
            String request = reader.readLine();
            String header;
            while ((header = reader.readLine()) != null && !header.isEmpty()) {
                // Headers are not needed; the file choice is by name only.
            }
            if (request == null) return;
            String[] parts = request.split(" ");
            String target = parts.length > 1 ? parts[1] : "";
            int query = target.indexOf('?');
            if (query >= 0) target = target.substring(0, query);
            String name = target.startsWith("/") ? target.substring(1) : target;
            OutputStream mOut = client.getOutputStream();
            if (name.startsWith("maia/")) {
                String fileName = name.substring("maia/".length());
                File dir = activeMaiaDir();
                File file =
                        dir == null || fileName.contains("/") || fileName.contains("..")
                                ? null
                                : new File(dir, fileName);
                if (file == null || !file.isFile() || !"GET".equals(parts[0])) {
                    reply(mOut, 404, "Not Found", "text/plain; charset=utf-8", "Not found".getBytes(StandardCharsets.UTF_8));
                    return;
                }
                String mType =
                        fileName.endsWith(".wasm")
                                ? "application/wasm"
                                : fileName.endsWith(".onnx")
                                        ? "application/octet-stream"
                                        : "text/javascript; charset=utf-8";
                byte[] mBody;
                try (InputStream in = new FileInputStream(file)) {
                    mBody = readAll(in);
                }
                reply(mOut, 200, "OK", mType, mBody);
                return;
            }
            String type = name.endsWith(".wasm") ? "application/wasm" : "text/javascript; charset=utf-8";
            File active = activeDir();
            File[] pair = active == null ? null : pair(active);
            File full = active == null ? null : new File(active, name);
            boolean isFull = pair != null && full.isFile() && (name.equals(pair[0].getName()) || name.equals(pair[1].getName()));
            boolean isLite =
                    SCRIPT.equals(name)
                            || WASM.equals(name)
                            || RODENT_SCRIPT.equals(name)
                            || RODENT_WASM.equals(name);
            OutputStream out = client.getOutputStream();
            if ((!isFull && !isLite) || !"GET".equals(parts[0])) {
                reply(out, 404, "Not Found", "text/plain; charset=utf-8", "Not found".getBytes(StandardCharsets.UTF_8));
                return;
            }
            byte[] body;
            if (isFull) {
                try (InputStream in = new FileInputStream(full)) {
                    body = readAll(in);
                }
            } else {
                try (InputStream in = assets.open("web/engine/" + name)) {
                    body = readAll(in);
                }
            }
            reply(out, 200, "OK", type, body);
        } catch (IOException ignored) {
            // The worker went away mid-answer; nothing to clean up beyond the socket.
        }
    }

    private static void reply(OutputStream out, int status, String text, String type, byte[] body) throws IOException {
        String head =
                "HTTP/1.1 " + status + " " + text + "\r\n"
                        + "Content-Type: " + type + "\r\n"
                        + "Content-Length: " + body.length + "\r\n"
                        + "Access-Control-Allow-Origin: *\r\n"
                        + "Cross-Origin-Resource-Policy: cross-origin\r\n"
                        + "Cache-Control: no-store\r\n"
                        + "Connection: close\r\n"
                        + "\r\n";
        out.write(head.getBytes(StandardCharsets.UTF_8));
        out.write(body);
        out.flush();
    }

    private static byte[] readAll(InputStream in) throws IOException {
        ByteArrayOutputStream buffer = new ByteArrayOutputStream();
        byte[] chunk = new byte[8192];
        for (int n; (n = in.read(chunk)) > 0; ) buffer.write(chunk, 0, n);
        return buffer.toByteArray();
    }
}
