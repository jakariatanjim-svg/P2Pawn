package io.github.jakariatanjim_svg.p2pawn;

import android.Manifest;
import android.bluetooth.BluetoothAdapter;
import android.bluetooth.BluetoothClass;
import android.bluetooth.BluetoothDevice;
import android.bluetooth.BluetoothServerSocket;
import android.bluetooth.BluetoothSocket;
import android.content.Context;
import android.net.wifi.WifiManager;
import android.os.Build;
import android.text.TextUtils;
import android.util.Log;

import org.json.JSONException;
import org.json.JSONObject;

import java.io.BufferedInputStream;
import java.io.ByteArrayOutputStream;
import java.io.Closeable;
import java.io.IOException;
import java.io.InputStream;
import java.io.OutputStream;
import java.net.DatagramPacket;
import java.net.DatagramSocket;
import java.net.Inet4Address;
import java.net.InetAddress;
import java.net.InetSocketAddress;
import java.net.InterfaceAddress;
import java.net.NetworkInterface;
import java.net.ServerSocket;
import java.net.Socket;
import java.net.SocketException;
import java.net.SocketTimeoutException;
import java.util.ArrayList;
import java.util.Collections;
import java.util.HashSet;
import java.util.List;
import java.util.Set;
import java.util.UUID;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;

/**
 * A line-based connection to another phone, over Wi-Fi (TCP, found by UDP
 * broadcast) or Bluetooth (RFCOMM to a paired phone). The web app's JavaScript
 * end is web/src/net/nearby.ts.
 */
final class LocalLink {
    private static final int GAME_PORT = 47613;
    private static final int DISCOVERY_PORT = 47614;
    private static final String PROBE = "p2pawn?1";
    private static final String REPLY = "p2pawn!1 ";
    private static final UUID SERVICE = UUID.fromString("6b7a3f0e-2d5c-4f4b-9b8e-1f6a2c4d8e90");
    private static final int MAX_LINE = 64 * 1024;

    private final MainActivity activity;
    private final Bridge.Sink sink;
    private final ExecutorService writer = Executors.newSingleThreadExecutor();
    private final Object lock = new Object();
    // Guarded by lock. stop() starts a new session; threads of older ones go quiet.
    private int session;
    private final List<Closeable> listening = new ArrayList<>();
    private Closeable connection;
    private OutputStream output;
    private WifiManager.MulticastLock multicast;

    LocalLink(MainActivity activity, Bridge.Sink sink) {
        this.activity = activity;
        this.sink = sink;
    }

    // ---------------- called on the main thread

    void host(String kind, String name) {
        int current = restart();
        if ("bluetooth".equals(kind)) withBluetooth(current, () -> hostBluetooth(current));
        else hostWifi(current, name);
    }

    void scan(String kind) {
        int current = restart();
        if ("bluetooth".equals(kind)) withBluetooth(current, () -> listPaired(current));
        else start(() -> discover(current));
    }

    void join(String kind, String id) {
        int current = restart();
        if ("bluetooth".equals(kind)) withBluetooth(current, () -> start(() -> joinBluetooth(current, id)));
        else start(() -> joinWifi(current, id));
    }

    void stop() {
        restart();
    }

    void send(String line) {
        writer.execute(() -> {
            OutputStream out;
            Closeable socket;
            synchronized (lock) {
                out = output;
                socket = connection;
            }
            if (out == null) return;
            try {
                out.write((line + "\n").getBytes("UTF-8"));
                out.flush();
            } catch (IOException e) {
                close(socket); // the reader reports it
            }
        });
    }

    private int restart() {
        List<Closeable> closing;
        int next;
        synchronized (lock) {
            next = ++session;
            closing = new ArrayList<>(listening);
            listening.clear();
            if (connection != null) closing.add(connection);
            connection = null;
            output = null;
        }
        for (Closeable item : closing) close(item);
        if (multicast != null && multicast.isHeld()) multicast.release();
        return next;
    }

    // ---------------- Wi-Fi

    private void hostWifi(int current, String name) {
        String addresses = localAddresses();
        if (addresses.isEmpty()) {
            error(current, "Connect to Wi-Fi or turn on the hotspot first");
            return;
        }
        // Some phones drop broadcasts without this, and discovery uses them.
        WifiManager wifi = (WifiManager) activity.getApplicationContext().getSystemService(Context.WIFI_SERVICE);
        if (wifi != null) {
            multicast = wifi.createMulticastLock("p2pawn");
            multicast.acquire();
        }
        start(() -> {
            try (ServerSocket server = new ServerSocket()) {
                if (!track(current, server)) return;
                server.setReuseAddress(true);
                server.bind(new InetSocketAddress(GAME_PORT));
                emit(current, "hosting", "info", addresses);
                while (alive(current)) {
                    Socket socket = server.accept();
                    socket.setTcpNoDelay(true);
                    socket.setSoTimeout(20000); // both sides ping every few seconds
                    connected(current, socket, socket.getInputStream(), socket.getOutputStream());
                }
            } catch (IOException e) {
                Log.w(MainActivity.TAG, "Wi-Fi hosting stopped", e);
                error(current, "Could not host on Wi-Fi");
            }
        });
        start(() -> answerDiscovery(current, name));
    }

    private void answerDiscovery(int current, String name) {
        try (DatagramSocket socket = new DatagramSocket(null)) {
            socket.setReuseAddress(true);
            socket.bind(new InetSocketAddress(DISCOVERY_PORT));
            if (!track(current, socket)) return;
            byte[] buffer = new byte[64];
            byte[] reply = (REPLY + name).getBytes("UTF-8");
            while (alive(current)) {
                DatagramPacket packet = new DatagramPacket(buffer, buffer.length);
                socket.receive(packet);
                if (PROBE.equals(new String(packet.getData(), 0, packet.getLength(), "UTF-8"))) {
                    socket.send(new DatagramPacket(reply, reply.length, packet.getSocketAddress()));
                }
            }
        } catch (IOException e) {
            // The other phone can still type the address.
            Log.d(MainActivity.TAG, "Discovery stopped", e);
        }
    }

    private void discover(int current) {
        Set<String> found = new HashSet<>();
        try (DatagramSocket socket = new DatagramSocket()) {
            if (!track(current, socket)) return;
            socket.setBroadcast(true);
            socket.setSoTimeout(300);
            byte[] probe = PROBE.getBytes("UTF-8");
            byte[] buffer = new byte[256];
            long end = System.currentTimeMillis() + 3000;
            long nextProbe = 0;
            while (alive(current) && System.currentTimeMillis() < end) {
                if (System.currentTimeMillis() >= nextProbe) {
                    broadcast(socket, probe);
                    nextProbe = System.currentTimeMillis() + 700;
                }
                try {
                    DatagramPacket packet = new DatagramPacket(buffer, buffer.length);
                    socket.receive(packet);
                    String text = new String(packet.getData(), 0, packet.getLength(), "UTF-8");
                    String address = packet.getAddress().getHostAddress();
                    if (text.startsWith(REPLY) && found.add(address)) {
                        String name = text.substring(REPLY.length());
                        found(current, address, name.substring(0, Math.min(32, name.length())));
                    }
                } catch (SocketTimeoutException quiet) {
                    // Keep listening until the time is up.
                }
            }
        } catch (IOException e) {
            Log.w(MainActivity.TAG, "Search failed", e);
        }
        emit(current, "scanDone", null, null);
    }

    private static void broadcast(DatagramSocket socket, byte[] data) {
        List<InetAddress> targets = new ArrayList<>();
        try {
            targets.add(InetAddress.getByName("255.255.255.255"));
            for (NetworkInterface net : Collections.list(NetworkInterface.getNetworkInterfaces())) {
                if (!net.isUp() || net.isLoopback()) continue;
                for (InterfaceAddress address : net.getInterfaceAddresses()) {
                    if (address.getBroadcast() != null) targets.add(address.getBroadcast());
                }
            }
        } catch (IOException e) {
            Log.d(MainActivity.TAG, "No broadcast address", e);
        }
        for (InetAddress target : targets) {
            try {
                socket.send(new DatagramPacket(data, data.length, target, DISCOVERY_PORT));
            } catch (IOException e) {
                Log.d(MainActivity.TAG, "Could not search " + target, e);
            }
        }
    }

    /** The addresses another phone on the same network can reach. */
    private static String localAddresses() {
        List<String> addresses = new ArrayList<>();
        try {
            for (NetworkInterface net : Collections.list(NetworkInterface.getNetworkInterfaces())) {
                String name = net.getName();
                // Skip mobile data and VPNs.
                if (!net.isUp() || net.isLoopback() || name.startsWith("rmnet") || name.startsWith("ccmni")
                        || name.startsWith("tun")) {
                    continue;
                }
                for (InetAddress address : Collections.list(net.getInetAddresses())) {
                    if (address instanceof Inet4Address && address.isSiteLocalAddress()) {
                        addresses.add(address.getHostAddress());
                    }
                }
            }
        } catch (SocketException e) {
            Log.w(MainActivity.TAG, "Cannot list networks", e);
        }
        return TextUtils.join(" or ", addresses);
    }

    private void joinWifi(int current, String address) {
        try {
            Socket socket = new Socket();
            if (!track(current, socket)) return;
            socket.connect(new InetSocketAddress(InetAddress.getByName(address), GAME_PORT), 8000);
            socket.setTcpNoDelay(true);
            socket.setSoTimeout(20000);
            connected(current, socket, socket.getInputStream(), socket.getOutputStream());
        } catch (IOException e) {
            Log.d(MainActivity.TAG, "Cannot reach " + address, e);
            error(current, "Could not reach the other phone");
        }
    }

    // ---------------- Bluetooth

    private void withBluetooth(int current, Runnable action) {
        BluetoothAdapter adapter = BluetoothAdapter.getDefaultAdapter();
        if (adapter == null) {
            error(current, "This phone has no Bluetooth");
            return;
        }
        String permission = Build.VERSION.SDK_INT >= 31
                ? Manifest.permission.BLUETOOTH_CONNECT : Manifest.permission.BLUETOOTH;
        Runnable run = () -> {
            if (alive(current)) action.run();
        };
        activity.withPermission(permission, () -> {
            if (adapter.isEnabled()) run.run();
            else activity.enableBluetooth(run, () -> error(current, "Turn on Bluetooth to play"));
        }, () -> error(current, "Allow P2Pawn to find nearby devices to play over Bluetooth"));
    }

    @SuppressWarnings("MissingPermission") // checked in withBluetooth
    private void hostBluetooth(int current) {
        BluetoothAdapter adapter = BluetoothAdapter.getDefaultAdapter();
        start(() -> {
            try (BluetoothServerSocket server = adapter.listenUsingRfcommWithServiceRecord("P2Pawn", SERVICE)) {
                if (!track(current, server)) return;
                emit(current, "hosting", "info", adapter.getName());
                while (alive(current)) {
                    BluetoothSocket socket = server.accept();
                    connected(current, socket, socket.getInputStream(), socket.getOutputStream());
                }
            } catch (IOException | SecurityException e) {
                Log.w(MainActivity.TAG, "Bluetooth hosting stopped", e);
                error(current, "Could not host over Bluetooth");
            }
        });
    }

    @SuppressWarnings("MissingPermission")
    private void listPaired(int current) {
        try {
            for (BluetoothDevice device : BluetoothAdapter.getDefaultAdapter().getBondedDevices()) {
                BluetoothClass type = device.getBluetoothClass();
                int major = type == null ? BluetoothClass.Device.Major.UNCATEGORIZED : type.getMajorDeviceClass();
                if (major == BluetoothClass.Device.Major.AUDIO_VIDEO
                        || major == BluetoothClass.Device.Major.PERIPHERAL
                        || major == BluetoothClass.Device.Major.WEARABLE) {
                    continue; // headphones, keyboards and watches can't play
                }
                String name = device.getName();
                found(current, device.getAddress(), name == null ? device.getAddress() : name);
            }
        } catch (SecurityException e) {
            Log.w(MainActivity.TAG, "Cannot list paired phones", e);
        }
        emit(current, "scanDone", null, null);
    }

    @SuppressWarnings("MissingPermission")
    private void joinBluetooth(int current, String address) {
        try {
            BluetoothSocket socket = BluetoothAdapter.getDefaultAdapter()
                    .getRemoteDevice(address)
                    .createRfcommSocketToServiceRecord(SERVICE);
            if (!track(current, socket)) return;
            socket.connect();
            connected(current, socket, socket.getInputStream(), socket.getOutputStream());
        } catch (IOException | IllegalArgumentException | SecurityException e) {
            Log.d(MainActivity.TAG, "Cannot reach " + address, e);
            error(current, "Could not reach the other phone. Is it hosting?");
        }
    }

    // ---------------- shared

    /** Remembers something to close on the next restart; false if already stale. */
    private boolean track(int current, Closeable item) {
        synchronized (lock) {
            if (current == session) {
                listening.add(item);
                return true;
            }
        }
        close(item);
        return false;
    }

    private void connected(int current, Closeable socket, InputStream in, OutputStream out) {
        Closeable previous;
        synchronized (lock) {
            if (current != session) {
                close(socket);
                return;
            }
            listening.remove(socket);
            previous = connection;
            connection = socket;
            output = out;
        }
        if (previous != null) close(previous); // a rejoin replaces the old connection
        emit(current, "connected", null, null);
        start(() -> {
            try {
                readLines(current, in);
            } catch (IOException e) {
                Log.d(MainActivity.TAG, "Connection ended", e);
            }
            boolean latest;
            synchronized (lock) {
                latest = connection == socket;
                if (latest) {
                    connection = null;
                    output = null;
                }
            }
            close(socket);
            if (latest) emit(current, "closed", null, null);
        });
    }

    private void readLines(int current, InputStream in) throws IOException {
        BufferedInputStream input = new BufferedInputStream(in);
        ByteArrayOutputStream line = new ByteArrayOutputStream();
        for (int b; alive(current) && (b = input.read()) >= 0; ) {
            if (b == '\n') {
                if (line.size() > 0) emit(current, "line", "data", line.toString("UTF-8"));
                line.reset();
            } else if (line.size() < MAX_LINE) {
                line.write(b);
            } else {
                throw new IOException("Line too long");
            }
        }
    }

    private boolean alive(int current) {
        synchronized (lock) {
            return current == session;
        }
    }

    private void found(int current, String id, String name) {
        try {
            if (alive(current)) sink.send(new JSONObject().put("type", "found").put("id", id).put("name", name));
        } catch (JSONException impossible) {
            throw new AssertionError(impossible);
        }
    }

    private void error(int current, String message) {
        emit(current, "error", "message", message);
    }

    private void emit(int current, String type, String key, String value) {
        try {
            JSONObject message = new JSONObject().put("type", type);
            if (key != null) message.put(key, value);
            if (alive(current)) sink.send(message);
        } catch (JSONException impossible) {
            throw new AssertionError(impossible);
        }
    }

    private static void start(Runnable task) {
        new Thread(task, "p2pawn-link").start();
    }

    private static void close(Closeable item) {
        try {
            if (item != null) item.close();
        } catch (IOException e) {
            Log.d(MainActivity.TAG, "Close failed", e);
        }
    }
}
