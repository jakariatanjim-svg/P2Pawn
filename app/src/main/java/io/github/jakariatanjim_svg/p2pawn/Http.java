package io.github.jakariatanjim_svg.p2pawn;

import android.content.Context;
import android.util.Log;

import org.json.JSONException;
import org.json.JSONObject;

import java.io.BufferedReader;
import java.io.ByteArrayOutputStream;
import java.io.IOException;
import java.io.InputStream;
import java.io.InputStreamReader;
import java.io.OutputStream;
import java.net.HttpURLConnection;
import java.net.URL;
import java.util.Iterator;
import java.util.Map;
import java.util.concurrent.ConcurrentHashMap;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;

/**
 * HTTPS requests for the web app, including Lichess's long-running streams.
 * Done natively so old phones can use the certificates in {@link Tls}.
 */
final class Http {
    private static final int MAX_BODY = 4 * 1024 * 1024;

    private static final class Request {
        volatile HttpURLConnection connection;
        volatile boolean cancelled;
    }

    private final Context context;
    private final Bridge.Sink sink;
    private final ExecutorService pool = Executors.newCachedThreadPool();
    private final Map<Integer, Request> active = new ConcurrentHashMap<>();

    Http(Context context, Bridge.Sink sink) {
        this.context = context.getApplicationContext();
        this.sink = sink;
    }

    void start(int id, String method, String url, String headers, String body, boolean stream) {
        Request request = new Request();
        active.put(id, request);
        pool.execute(() -> run(id, request, method, url, headers, body, stream));
    }

    void cancel(int id) {
        Request request = active.remove(id);
        if (request == null) return;
        request.cancelled = true;
        HttpURLConnection connection = request.connection;
        if (connection != null) pool.execute(connection::disconnect);
    }

    void cancelAll() {
        for (Integer id : active.keySet()) cancel(id);
    }

    private void run(int id, Request request, String method, String url, String headers, String body,
            boolean stream) {
        HttpURLConnection connection = null;
        try {
            URL target = new URL(url);
            if (!"https".equals(target.getProtocol())) throw new IOException("Only https is allowed");
            connection = (HttpURLConnection) target.openConnection();
            Tls.apply(context, connection);
            request.connection = connection;
            if (request.cancelled) return; // cancelled before there was anything to close
            connection.setRequestMethod(method);
            connection.setConnectTimeout(15000);
            // Lichess sends an empty line every few seconds to keep streams open.
            connection.setReadTimeout(stream ? 60000 : 30000);
            connection.setUseCaches(false);
            // Compression could hold back lines of a live stream.
            if (stream) connection.setRequestProperty("Accept-Encoding", "identity");
            JSONObject fields = new JSONObject(headers);
            for (Iterator<String> keys = fields.keys(); keys.hasNext(); ) {
                String key = keys.next();
                connection.setRequestProperty(key, fields.getString(key));
            }
            if (method.equals("POST") || method.equals("PUT")) {
                byte[] data = body.getBytes("UTF-8");
                connection.setDoOutput(true);
                connection.setFixedLengthStreamingMode(data.length);
                try (OutputStream out = connection.getOutputStream()) {
                    out.write(data);
                }
            }
            int status = connection.getResponseCode();
            InputStream input = status >= 400 ? connection.getErrorStream() : connection.getInputStream();
            if (stream && status < 400) {
                BufferedReader reader = new BufferedReader(new InputStreamReader(input, "UTF-8"));
                String line;
                while (!request.cancelled && (line = reader.readLine()) != null) {
                    if (line.trim().length() > 0) send(request, message(id, "line").put("data", line));
                }
                send(request, message(id, "done").put("status", status).put("body", ""));
            } else {
                String text = input == null ? "" : read(input);
                send(request, message(id, "done").put("status", status).put("body", text));
            }
        } catch (IOException | JSONException | RuntimeException e) {
            if (!request.cancelled) Log.w(MainActivity.TAG, "Request failed: " + url, e);
            try {
                send(request, message(id, "error"));
            } catch (JSONException impossible) {
                throw new AssertionError(impossible);
            }
        } finally {
            if (connection != null && (stream || request.cancelled)) connection.disconnect();
            active.remove(id);
        }
    }

    private static JSONObject message(int id, String type) throws JSONException {
        return new JSONObject().put("id", id).put("type", type);
    }

    private void send(Request request, JSONObject message) {
        if (!request.cancelled) sink.send(message);
    }

    private static String read(InputStream input) throws IOException {
        try (InputStream in = input) {
            ByteArrayOutputStream out = new ByteArrayOutputStream();
            byte[] buffer = new byte[8192];
            for (int n; (n = in.read(buffer)) > 0; ) {
                if (out.size() + n > MAX_BODY) throw new IOException("Response too large");
                out.write(buffer, 0, n);
            }
            return out.toString("UTF-8");
        }
    }
}
