package cn.xingjian.local;

import java.io.ByteArrayInputStream;
import java.nio.charset.StandardCharsets;
import java.security.GeneralSecurityException;
import java.security.SecureRandom;
import java.util.Arrays;
import javax.crypto.KeyGenerator;
import javax.crypto.SecretKey;

/** Offline JVM checks. Uses throwaway bytes and a temporary Java key, never the Android credential. */
public final class SecureMiMoTest {
    private static int count;

    private static void check(boolean value) {
        if (!value) throw new AssertionError("MiMo test " + (count + 1));
        count++;
    }

    private static void expectRejected(SecretKey key, byte[] data) throws Exception {
        try {
            SecureMiMo.Envelope.open(key, data);
            throw new AssertionError("Malformed or unauthenticated data accepted");
        } catch (GeneralSecurityException expected) {
            count++;
        }
    }

    public static void main(String[] args) throws Exception {
        KeyGenerator generator = KeyGenerator.getInstance("AES");
        generator.init(256);
        SecretKey wrapping = generator.generateKey();
        SecureRandom random = new SecureRandom();
        for (int model = 0; model < 2; model++) {
            for (int n : new int[]{12, 45, 512}) {
                byte[] plain = new byte[n];
                random.nextBytes(plain);
                byte[] a = SecureMiMo.Envelope.seal(wrapping, plain, model);
                byte[] b = SecureMiMo.Envelope.seal(wrapping, plain, model);
                check(!Arrays.equals(a, b));
                check(SecureMiMo.Envelope.index(a) == model);
                check(Arrays.equals(plain, SecureMiMo.Envelope.open(wrapping, a)));
                check(Arrays.equals(plain, SecureMiMo.Envelope.open(wrapping, b)));
                expectRejected(generator.generateKey(), a);
                expectRejected(wrapping, new byte[0]);
                expectRejected(wrapping, Arrays.copyOf(a, a.length - 1));
                for (int position : new int[]{0, 4, 5, 21, 64, 65, 79, a.length - 1}) {
                    byte[] changed = a.clone();
                    changed[position] ^= 1;
                    expectRejected(wrapping, changed);
                }
            }
        }
        check(SecureMiMo.input("").length == 0);
        check(SecureMiMo.input("sk-" + "x".repeat(9)).length == 12);
        check(SecureMiMo.input("sk-" + "x".repeat(510)) == null);
        for (String prefix : new String[]{"tp-", "sk-proj-", "sk-admin-", "sk-svcacct-", "sk- ", "sk-\r\n"}) {
            check(SecureMiMo.input(prefix + "x".repeat(20)) == null);
        }
        String text = "苏博本馆 10:30";
        check(text.equals(SecureMiMo.limited(new ByteArrayInputStream(text.getBytes(StandardCharsets.UTF_8)))));
        check(SecureMiMo.limited(new ByteArrayInputStream(new byte[98304])).length() == 98304);
        try {
            SecureMiMo.limited(new ByteArrayInputStream(new byte[98305]));
            throw new AssertionError("Oversized response accepted");
        } catch (SecureMiMo.UserError expected) {
            check(expected.getCause() == null);
        }
        System.out.println("SecureMiMo offline checks passed: " + count);
    }
}
