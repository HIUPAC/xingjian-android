package cn.xingjian.local;

import android.Manifest;
import android.app.Activity;
import android.content.Intent;
import android.content.pm.PackageManager;
import android.media.AudioFormat;
import android.media.AudioRecord;
import android.media.MediaRecorder;
import android.net.Uri;
import android.os.Handler;
import android.os.Looper;
import android.os.SystemClock;
import android.provider.Settings;
import android.view.MotionEvent;

import java.io.IOException;
import java.util.Arrays;
import java.util.concurrent.Executor;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import java.util.function.BiConsumer;
import java.util.function.BooleanSupplier;
import javax.net.ssl.HttpsURLConnection;

/** Foreground only. The UI thread owns sessions; one worker owns the recorder and PCM. */
final class VoiceInput {
    static final int PERMISSION = 2401;
    private static final String MIC = Manifest.permission.RECORD_AUDIO;
    private final Activity host;
    private final SecureMiMo ai;
    private final BooleanSupplier visible;
    private final BiConsumer<String, String> post;
    private final Handler ui = new Handler(Looper.getMainLooper());
    private final ExecutorService worker = Executors.newSingleThreadExecutor();
    private final Executor network;
    private final VoiceTurn turn = new VoiceTurn();
    private Session current;
    private long down, up;
    private boolean claimed, requesting;

    VoiceInput(Activity host, SecureMiMo ai, BooleanSupplier visible,
               BiConsumer<String, String> post, Executor network) {
        this.host = host;
        this.ai = ai;
        this.visible = visible;
        this.post = post;
        this.network = network;
    }

    boolean permitted() { return host.checkSelfPermission(MIC) == PackageManager.PERMISSION_GRANTED; }

    void permission() {
        if (requesting || !visible.getAsBoolean()) return;
        if (permitted()) { permissionResult(); return; }
        try {
            if (host.getPreferences(0).getBoolean("voiceMicDenied", false)
                    && !host.shouldShowRequestPermissionRationale(MIC)) {
                host.startActivity(new Intent(Settings.ACTION_APPLICATION_DETAILS_SETTINGS,
                        Uri.parse("package:" + host.getPackageName())));
                return;
            }
            requesting = true;
            host.requestPermissions(new String[]{MIC}, PERMISSION);
        } catch (RuntimeException ignored) {
            requesting = false;
            post.accept("microphone", "请到系统设置中允许行笺使用麦克风，或改用键盘。");
        }
    }

    void permissionResult() {
        requesting = false;
        boolean allowed = permitted();
        host.getPreferences(0).edit().putBoolean("voiceMicDenied", !allowed).apply();
        post.accept("microphone", allowed ? "麦克风已开启，按住说话或轻点听写。"
                : "未开启麦克风。可以打字，或再次点话筒管理权限。");
        // A permission dialog may outlive the press. Never start recording from its result.
    }

    private final class Session {
        final int id;
        final long finger, created = SystemClock.uptimeMillis();
        final Runnable timeout = () -> fail(this, "语音操作超时，请重新录制。");
        volatile boolean stopped, cancelled;
        volatile VoiceClip clip;
        boolean dictating, ready, submit, uploading;
        String template;
        Session(int id, boolean tapOnly) {
            this.id = id;
            dictating = tapOnly;
            finger = tapOnly ? 0 : down;
        }
    }

    // Touch down does not grant navigator.userActivation on touch screens.
    // Tie it to a single unobscured native pointer instead of weakening the chat guard.
    void touch(MotionEvent e) {
        int action = e.getActionMasked();
        if (action == MotionEvent.ACTION_CANCEL || action == MotionEvent.ACTION_POINTER_DOWN
                || (e.getFlags() & MotionEvent.FLAG_WINDOW_IS_OBSCURED) != 0) {
            down = up = 0;
            if (current != null && !current.submit) cancel(true);
        } else if (action == MotionEvent.ACTION_DOWN) {
            if (current != null && !current.submit && !current.dictating) cancel(true);
            down = e.getDownTime();
            up = 0;
            claimed = false;
        } else if (action == MotionEvent.ACTION_UP && down == e.getDownTime()) {
            up = e.getEventTime();
            Session s = current;
            if (s != null && !s.dictating && !s.submit && s.finger == down) {
                released(s);
            }
        }
    }

    private void released(Session s) {
        // End a hold at physical release even if the WebView is busy. A tap
        // may continue only when the matching pointerup chose dictation.
        if (up - down >= 400) s.stopped = true;
        ui.postDelayed(() -> {
            if (current == s && !s.dictating && !s.submit) cancel(true);
        }, VoiceTurn.RELEASE_MS);
    }

    void start(int id, boolean tapOnly) {
        if (id <= 0) return;
        long now = SystemClock.uptimeMillis();
        if (!visible.getAsBoolean() || current != null || !permitted() || !ai.configured()
                || (!tapOnly && (claimed || down <= 0 || now - down > 1000))) {
            event(id, "error", "未开始录音，请在助手中核对麦克风和小米设置后再试。");
            return;
        }
        claimed = true;
        turn.clear();
        Session s = current = new Session(id, tapOnly);
        // A fast tap can arrive in full before the bridge processes pointerdown.
        if (!tapOnly && up != 0) released(s);
        ui.postDelayed(s.timeout, 80000);
        worker.execute(() -> capture(s));
    }

    void finish(int id, String mode, String context) {
        Session s = current;
        if (s == null || s.id != id || s.submit) return;
        long now = SystemClock.uptimeMillis();
        if (!visible.getAsBoolean() || !permitted()) { cancel(true); return; }
        if (s.dictating) {
            // This path is guarded by a second explicit action on the Done button.
            if (!"done".equals(mode)) { cancel(true); return; }
        } else {
            if (s.finger != down || !VoiceTurn.released(down, up, now)) { cancel(true); return; }
            if ("tap".equals(mode) && up - down < 400 && !s.stopped) {
                s.dictating = true;
                return;
            }
            if ("ask".equals(mode) && VoiceTurn.canAsk(down, up, now, context)) {
                s.template = context;
            } else if (!"edit".equals(mode)) {
                fail(s, "没有发送，请重新按住说话。");
                return;
            }
        }
        s.submit = s.stopped = true;
        if (s.ready) transcribe(s);
    }

    private AudioRecord openRecorder() throws IOException {
        int channel = AudioFormat.CHANNEL_IN_MONO, bits = AudioFormat.ENCODING_PCM_16BIT;
        for (int rate : new int[]{16000, 48000, 44100}) {
            int min = AudioRecord.getMinBufferSize(rate, channel, bits);
            if (min <= 0) continue;
            if (host.checkSelfPermission(MIC) != PackageManager.PERMISSION_GRANTED) throw new IOException();
            AudioRecord recorder = null;
            try {
                recorder = new AudioRecord(MediaRecorder.AudioSource.VOICE_RECOGNITION,
                        rate, channel, bits, Math.max(min * 2, rate / 4));
                if (recorder.getState() == AudioRecord.STATE_INITIALIZED) return recorder;
            } catch (IllegalArgumentException | UnsupportedOperationException ignored) {
                // Try the device's native sample rate.
            }
            if (recorder != null) recorder.release();
        }
        throw new IOException();
    }

    private void capture(Session s) {
        AudioRecord recorder = null;
        short[] pcm = null;
        boolean ok = false;
        try {
            if (s.cancelled || s.stopped || SystemClock.uptimeMillis() - s.created > 3500) throw new IOException();
            recorder = openRecorder();
            int rate = recorder.getSampleRate();
            VoiceClip clip = s.clip = new VoiceClip(rate);
            pcm = new short[rate / 50];
            if (s.cancelled || s.stopped) throw new IOException();
            recorder.startRecording();
            if (recorder.getRecordingState() != AudioRecord.RECORDSTATE_RECORDING) throw new IOException();
            ui.post(() -> {
                if (current == s && !s.submit) event(s.id, "listening", "");
            });
            long started = SystemClock.elapsedRealtime(), last = started;
            int peak = 0, tick = 0;
            while (!s.stopped && !s.cancelled && clip.remaining() > 0) {
                long now = SystemClock.elapsedRealtime();
                if (now - last > 2500) throw new IOException();
                if (now - started >= VoiceClip.SECONDS * 1000L) break;
                int n = recorder.read(pcm, 0, Math.min(clip.remaining(), pcm.length), AudioRecord.READ_NON_BLOCKING);
                if (n < 0) throw new IOException();
                if (n == 0) { Thread.sleep(10); continue; }
                last = now;
                clip.append(pcm, n);
                peak = Math.max(peak, clip.level());
                int elapsed = clip.millis();
                if (elapsed - tick >= 50) {
                    int level = peak;
                    peak = 0;
                    tick = elapsed;
                    ui.post(() -> {
                        if (current == s && !s.submit) post.accept("voiceLevel", s.id + "|" + elapsed + "|" + level);
                    });
                }
            }
            ok = true;
        } catch (InterruptedException interrupted) {
            Thread.currentThread().interrupt();
        } catch (IOException | RuntimeException ignored) {
            // Do not log recording data or device errors.
        } finally {
            if (recorder != null) {
                try { recorder.stop(); } catch (RuntimeException ignored) {}
                try { recorder.release(); } catch (RuntimeException ignored) {}
            }
            if (pcm != null) Arrays.fill(pcm, (short)0);
            boolean success = ok;
            if (s.cancelled) {
                if (s.clip != null) s.clip.close();
            } else {
                ui.post(() -> recorded(s, success));
            }
        }
    }

    private void recorded(Session s, boolean success) {
        s.ready = true;
        if (current != s) { if (s.clip != null) s.clip.close(); return; }
        if (!success) {
            fail(s, s.stopped ? "说话时间太短，请重新试试。" : "无法录音，请检查麦克风是否关闭或被占用。");
        } else if (s.submit) transcribe(s);
        else if (!s.stopped) event(s.id, "limit", "");
    }

    private void transcribe(Session s) {
        if (!visible.getAsBoolean() || s.cancelled || !s.submit) { cancel(true); return; }
        VoiceClip clip = s.clip;
        if (clip.millis() < VoiceClip.MIN_MS) { fail(s, "说话时间太短，请多说几个字。"); return; }
        if (!clip.hasSpeechLevel()) { fail(s, "没听到声音，请检查麦克风或靠近一点。"); return; }
        s.uploading = true;
        ui.removeCallbacks(s.timeout);
        ui.postDelayed(s.timeout, 62000);
        worker.execute(() -> {
            try (clip) {
                if (s.cancelled) return;
                String text = ai.transcribe(clip);
                ui.post(() -> delivered(s, text));
            } catch (SecureMiMo.UserError e) {
                ui.post(() -> fail(s, e.getMessage()));
            } catch (Exception ignored) {
                ui.post(() -> fail(s, "语音转写失败，请检查网络后重试。"));
            }
        });
    }

    private void delivered(Session s, String text) {
        if (current != s) return;
        if (!visible.getAsBoolean()) { cancel(true); return; }
        ui.removeCallbacks(s.timeout);
        current = null;
        boolean ask = turn.prepare(s.id, s.template, text, SystemClock.uptimeMillis());
        if (ask) ui.postDelayed(() -> turn.revoke(s.id), 5100);
        event(s.id, ask ? "ask" : "draft", text);
    }

    String take(int id) { return turn.take(id, SystemClock.uptimeMillis()); }

    private void event(int id, String type, String text) {
        post.accept("voice", id + "|" + type + "|" + text);
    }

    private void fail(Session s, String text) {
        if (current != s) return;
        cancel(false);
        event(s.id, "error", text);
    }

    void drop(int id) {
        turn.revoke(id);
        if (current != null && current.id == id) cancel(false);
    }

    void cancel(boolean notify) {
        down = up = 0;
        turn.clear();
        Session s = current;
        if (s == null) return;
        current = null;
        ui.removeCallbacks(s.timeout);
        s.cancelled = true;
        VoiceClip clip = s.clip;
        if (clip != null) {
            HttpsURLConnection socket = clip.cancel();
            if (socket != null) network.execute(socket::disconnect);
            if (s.ready && !s.uploading) clip.close();
        }
        if (notify) event(s.id, "cancel", "");
    }

    void destroy() {
        cancel(false);
        // Leave pending cleanup work intact: an interrupted queue could drop
        // recorded() or the try-with-resources task before it erases the PCM.
        // cancel() already invalidates the session and interrupts its I/O.
        worker.shutdown();
    }
}
