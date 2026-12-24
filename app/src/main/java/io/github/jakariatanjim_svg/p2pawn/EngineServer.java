package io.github.jakariatanjim_svg.p2pawn;

import android.content.res.AssetManager;

import java.io.BufferedReader;
import java.io.ByteArrayOutputStream;
import java.io.IOException;
import java.io.InputStream;
import java.io.InputStreamReader;
import java.io.OutputStream;
import java.net.InetAddress;
import java.net.ServerSocket;
import java.net.Socket;
import java.nio.charset.StandardCharsets;

/**
 * Serves the two Stockfish worker files from the app's own assets, on the
 * loopback address only. The page comes from the file origin, and a Web
 * Worker cannot be constructed from that origin — served over http from
 * this same phone, with a wildcard CORS header, it can. Nothing leaves
 * the device: the socket accepts loopback connections and nothing else,
 * and only the two fixed engine filenames are ever answered.
 */
final class EngineServer {
    private static final String SCRIPT = "stockfish-19-lite-single.js";
    private static final String WASM = "stockfish-19-lite-single.wasm";

    private final AssetManager assets;
    private final ServerSocket server;
    private final int port;
    private volatile boolean closed;

    EngineServer(AssetManager assets) throws IOException {
        this.assets = assets;
        server = new ServerSocket(0, 50, InetAddress.getByName("127.0.0.1"));
        port = server.getLocalPort();
        Thread thread = new Thread(this::serve, "p2pawn-engine");
        thread.setDaemon(true);
        thread.start();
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

    private void serve() {
        while (!closed) {
            try {
                Socket socket = server.accept();
                Thread handler = new Thread(() -> handle(socket), "p2pawn-engine-client");
                handler.setDaemon(true);
                handler.start();
            } catch (IOException e) {
                if (!closed) android.util.Log.w(MainActivity.TAG, "Engine server stopped", e);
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
            String type = SCRIPT.equals(name)
                    ? "text/javascript; charset=utf-8"
                    : WASM.equals(name) ? "application/wasm" : null;
            OutputStream out = client.getOutputStream();
            if (type == null || !"GET".equals(parts[0])) {
                reply(out, 404, "Not Found", "text/plain; charset=utf-8", "Not found".getBytes(StandardCharsets.UTF_8));
                return;
            }
            byte[] body;
            try (InputStream in = assets.open("web/engine/" + name)) {
                body = readAll(in);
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
