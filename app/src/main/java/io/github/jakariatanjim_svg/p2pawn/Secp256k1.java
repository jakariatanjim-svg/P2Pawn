package io.github.jakariatanjim_svg.p2pawn;

import java.math.BigInteger;

/**
 * Just enough secp256k1 to turn a secret into its public key.
 *
 * The web app normally asks the signing library for this, but the WebView on
 * older phones (Android 5 and 6, Chrome 37) cannot run that library at all, and
 * the friends screen ended up with no ID to show. The maths is the same on both
 * sides, so this gives those phones exactly the same key.
 */
final class Secp256k1 {
    private static final BigInteger P =
            new BigInteger("FFFFFFFFFFFFFFFFFFFFFFFFFFFFFFFFFFFFFFFFFFFFFFFFFFFFFFFEFFFFFC2F", 16);
    private static final BigInteger N =
            new BigInteger("FFFFFFFFFFFFFFFFFFFFFFFFFFFFFFFEBAAEDCE6AF48A03BBFD25E8CD0364141", 16);
    private static final BigInteger GX =
            new BigInteger("79BE667EF9DCBBAC55A06295CE870B07029BFCDB2DCE28D959F2815B16F81798", 16);
    private static final BigInteger GY =
            new BigInteger("483ADA7726A3C4655DA4FBFC0E1108A8FD17B448A68554199C47D08FFB10D4B8", 16);
    private static final BigInteger THREE = BigInteger.valueOf(3);

    private Secp256k1() {
    }

    /** The x-only public key (BIP-340) as 64 lowercase hex letters, or "" if the secret is not usable. */
    static String xOnly(String secretHex) {
        if (secretHex == null || !secretHex.matches("[0-9a-fA-F]{64}")) return "";
        BigInteger secret = new BigInteger(secretHex, 16);
        if (secret.signum() <= 0 || secret.compareTo(N) >= 0) return "";
        BigInteger[] point = multiply(secret);
        String hex = point[0].toString(16);
        while (hex.length() < 64) hex = "0" + hex;
        return hex;
    }

    /** secret · G, as {x, y}. */
    private static BigInteger[] multiply(BigInteger secret) {
        BigInteger[] sum = null;
        BigInteger[] step = {GX, GY};
        for (int bit = 0; bit < secret.bitLength(); bit++) {
            if (secret.testBit(bit)) sum = add(sum, step);
            step = add(step, step);
        }
        return sum == null ? new BigInteger[]{BigInteger.ONE, BigInteger.ONE} : sum;
    }

    /** Point addition on the curve; null is the point at infinity. */
    private static BigInteger[] add(BigInteger[] a, BigInteger[] b) {
        if (a == null) return b;
        if (b == null) return a;
        BigInteger slope;
        if (a[0].equals(b[0])) {
            if (!a[1].equals(b[1]) || a[1].signum() == 0) return null;
            // Doubling: the tangent at the point.
            slope = a[0].multiply(a[0]).multiply(THREE).multiply(a[1].shiftLeft(1).modInverse(P)).mod(P);
        } else {
            slope = b[1].subtract(a[1]).multiply(b[0].subtract(a[0]).modInverse(P)).mod(P);
        }
        BigInteger x = slope.multiply(slope).subtract(a[0]).subtract(b[0]).mod(P);
        BigInteger y = slope.multiply(a[0].subtract(x)).subtract(a[1]).mod(P);
        return new BigInteger[]{x, y};
    }
}
