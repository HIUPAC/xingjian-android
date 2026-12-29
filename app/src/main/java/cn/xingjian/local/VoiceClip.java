package cn.xingjian.local;

import java.io.BufferedOutputStream;
import java.io.IOException;
import java.io.OutputStream;
import java.nio.ByteBuffer;
import java.nio.ByteOrder;
import java.nio.charset.StandardCharsets;
import java.util.Arrays;
import java.util.Base64;
import javax.net.ssl.HttpsURLConnection;

/**
 * One bounded, mono PCM recording. Audio never goes through the JS bridge,
 * the file system, a JSON String or a second, full-sized Base64 buffer.
 */
final class VoiceClip implements AutoCloseable {
    static final int SECONDS = 60;
    static final int MIN_MS = 400;
    private static final int HEADER = 44;
    private static final byte[] PREFIX = ("{\"model\":\"mimo-v2.5-asr\",\"messages\":[{\"role\":\"user\","
            + "\"content\":[{\"type\":\"input_audio\",\"input_audio\":{\"data\":\"data:audio/wav;base64,")
            .getBytes(StandardCharsets.US_ASCII);
    private static final byte[] SUFFIX = "\"}}]}],\"asr_options\":{\"language\":\"auto\"},\"stream\":false}"
            .getBytes(StandardCharsets.US_ASCII);
    private final int rate;
    private final byte[] wav;
    private int samples, audible, level;
    private volatile boolean cancelled;
    private volatile HttpsURLConnection connection;

    VoiceClip(int sampleRate) {
        if (sampleRate < 8000 || sampleRate > 48000) throw new IllegalArgumentException();
        rate = sampleRate;
        wav = new byte[HEADER + rate * 2 * SECONDS];
    }

    int remaining() { return rate * SECONDS - samples; }
    int millis() { return (int)(samples * 1000L / rate); }
    int level() { return level; }
    boolean hasSpeechLevel() { return audible >= rate / 12; }

    // Feed ~20 ms at a time. Normalise the actual RMS in dB, including quiet speech.
    void append(short[] pcm, int count) {
        if (count <= 0 || count > pcm.length || count > remaining() || cancelled)
            throw new IllegalArgumentException();
        int offset = HEADER + samples * 2;
        long energy = 0;
        for (int i = 0; i < count; i++) {
            int s = pcm[i];
            energy += s * s;
            wav[offset++] = (byte)s;
            wav[offset++] = (byte)(s >> 8);
        }
        double rms = Math.sqrt((double)energy / count);
        if (rms >= 33) audible += count; // ignore muted devices and very brief transients
        double db = 20 * Math.log10(Math.max(rms, 1) / 32768);
        level = (int)Math.round(Math.max(0, Math.min(100, (db + 63) * 2)));
        samples += count;
    }

    int contentLength() { return PREFIX.length + 4 * ((HEADER + samples * 2 + 2) / 3) + SUFFIX.length; }

    void attach(HttpsURLConnection active) throws IOException {
        connection = active;
        check();
    }
    void detach() { connection = null; }

    // Signal immediately. The owner disconnects a possibly blocked socket off the UI thread.
    HttpsURLConnection cancel() {
        cancelled = true;
        return connection;
    }
    boolean cancelled() { return cancelled; }
    void check() throws IOException {
        if (cancelled || Thread.currentThread().isInterrupted()) throw new IOException("Cancelled");
    }

    void writeTo(OutputStream out) throws IOException {
        check();
        if (millis() < MIN_MS || !hasSpeechLevel()) throw new IOException("No speech");
        int data = samples * 2;
        ByteBuffer.wrap(wav, 0, HEADER).order(ByteOrder.LITTLE_ENDIAN)
                .putInt(0x46464952).putInt(data + 36).putInt(0x45564157) // RIFF, WAVE
                .putInt(0x20746D66).putInt(16).putShort((short)1).putShort((short)1) // fmt, PCM mono
                .putInt(rate).putInt(rate * 2).putShort((short)2).putShort((short)16)
                .putInt(0x61746164).putInt(data); // data
        out.write(PREFIX);
        // Some Android encoders emit individual Base64 bytes. Coalesce them
        // before TLS, flush the padding, and leave the HTTP stream open for SUFFIX.
        try (OutputStream encoder = Base64.getEncoder().wrap(new BufferedOutputStream(out, 16384) {
            @Override public void close() throws IOException {
                try { check(); flush(); }
                finally { Arrays.fill(buf, (byte)0); count = 0; }
            }
        })) {
            for (int i = 0; i < HEADER + data; i += 12288) {
                check();
                encoder.write(wav, i, Math.min(12288, HEADER + data - i));
            }
        }
        check();
        out.write(SUFFIX);
    }

    @Override public void close() {
        cancelled = true;
        Arrays.fill(wav, (byte)0);
        samples = audible = level = 0;
    }
}
