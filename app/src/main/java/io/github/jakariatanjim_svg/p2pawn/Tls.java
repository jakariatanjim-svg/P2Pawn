package io.github.jakariatanjim_svg.p2pawn;

import android.content.Context;
import android.os.Build;
import android.util.Log;

import java.io.IOException;
import java.io.InputStream;
import java.net.HttpURLConnection;
import java.security.GeneralSecurityException;
import java.security.KeyStore;
import java.security.cert.Certificate;
import java.security.cert.CertificateFactory;
import java.util.Enumeration;

import javax.net.ssl.HttpsURLConnection;
import javax.net.ssl.SSLContext;
import javax.net.ssl.SSLSocketFactory;
import javax.net.ssl.TrustManagerFactory;

/**
 * Android 7 and older do not know several certificate authorities that Lichess
 * and GitHub use today. There, trust the phone's authorities plus the public
 * roots in res/raw/roots.pem. Certificates are still fully checked.
 */
final class Tls {
    private static SSLSocketFactory factory;

    private Tls() {}

    static void apply(Context context, HttpURLConnection connection) {
        if (Build.VERSION.SDK_INT >= 26 || !(connection instanceof HttpsURLConnection)) return;
        SSLSocketFactory custom = factory(context);
        if (custom != null) ((HttpsURLConnection) connection).setSSLSocketFactory(custom);
    }

    private static synchronized SSLSocketFactory factory(Context context) {
        if (factory != null) return factory;
        try (InputStream roots = context.getResources().openRawResource(R.raw.roots)) {
            KeyStore store = KeyStore.getInstance(KeyStore.getDefaultType());
            store.load(null, null);
            KeyStore phone = KeyStore.getInstance("AndroidCAStore");
            phone.load(null);
            for (Enumeration<String> names = phone.aliases(); names.hasMoreElements(); ) {
                String name = names.nextElement();
                // Not certificates the user added; only the ones Android ships.
                if (name.startsWith("system:")) store.setCertificateEntry(name, phone.getCertificate(name));
            }
            int count = 0;
            for (Certificate root : CertificateFactory.getInstance("X.509").generateCertificates(roots)) {
                store.setCertificateEntry("bundled:" + count++, root);
            }
            TrustManagerFactory trust = TrustManagerFactory.getInstance(TrustManagerFactory.getDefaultAlgorithm());
            trust.init(store);
            SSLContext tls = SSLContext.getInstance("TLS");
            tls.init(null, trust.getTrustManagers(), null);
            factory = tls.getSocketFactory();
        } catch (IOException | GeneralSecurityException e) {
            Log.w(MainActivity.TAG, "Using only the phone's certificates", e);
        }
        return factory;
    }
}
