package com.gasagent.app;

import android.Manifest;
import android.content.res.AssetManager;
import android.media.AudioFormat;
import android.media.AudioRecord;
import android.media.MediaRecorder;
import android.os.Handler;
import android.os.Looper;

import com.getcapacitor.JSObject;
import com.getcapacitor.PermissionState;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;
import com.getcapacitor.annotation.Permission;
import com.getcapacitor.annotation.PermissionCallback;

import java.nio.charset.StandardCharsets;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;

/** التقاط PCM محلي فقط. يفصل التسجيل عن تحميل النموذج حتى لا تضيع بداية الجملة. */
@CapacitorPlugin(name = "Voice", permissions = {
    @Permission(alias = "mic", strings = { Manifest.permission.RECORD_AUDIO })
})
public class VoicePlugin extends Plugin {
    private static final int RATE = 16000, FRAME = 320, MAX = 25 * RATE;
    private static native long loadModel(AssetManager assets);
    private static native void disposeModel(long handle);
    private static native void setCancelled(long handle, boolean cancelled);
    private static native byte[] decode(long handle, short[] pcm, int count, int threads, String hints);

    private final Handler main = new Handler(Looper.getMainLooper());
    private final ExecutorService audio = Executors.newSingleThreadExecutor();
    private final ExecutorService inference = Executors.newSingleThreadExecutor();
    private volatile Session active;
    private volatile boolean destroyed;
    private PluginCall pending;
    private long model; // إنشاء وتحرير على خيط الاستدلال فقط. الإلغاء متزامن مع التحرير.
    private final Runnable unload = () -> {
        if (active == null && !destroyed) inference.execute(this::freeModel);
    };

    private static class Session {
        final String id, hints;
        final boolean hold;
        volatile boolean stop;
        Session(PluginCall call) {
            id = call.getString("id", "");
            hints = call.getString("hints", "");
            hold = call.getBoolean("hold", false);
        }
    }

    private boolean ready() {
        if (model != 0) return true;
        if (destroyed) return false;
        try {
            System.loadLibrary("samra_voice");
            long loaded = loadModel(getContext().getAssets());
            synchronized (this) { model = loaded; }
            return loaded != 0;
        } catch (LinkageError | RuntimeException | OutOfMemoryError e) {
            return false;
        }
    }

    private synchronized void freeModel() {
        if (model != 0) { disposeModel(model); model = 0; }
    }

    private void idle() {
        main.removeCallbacks(unload);
        if (!destroyed) main.postDelayed(unload, 120000);
    }

    @PluginMethod
    public void prepare(PluginCall call) {
        main.post(() -> {
            if (!destroyed) {
                inference.execute(this::ready);
                idle();
            }
            call.resolve();
        });
    }

    @PluginMethod
    public void start(PluginCall call) {
        main.post(() -> {
            if (destroyed || active != null || pending != null) {
                call.reject("الميكروفون مشغول", "BUSY");
                return;
            }
            if (getPermissionState("mic") != PermissionState.GRANTED) {
                pending = call;
                requestPermissionForAlias("mic", call, "micPerm");
            } else begin(call);
        });
    }

    @PermissionCallback
    private void micPerm(PluginCall call) {
        main.post(() -> {
            if (pending != call || destroyed) { call.resolve(); return; }
            pending = null;
            if (getPermissionState("mic") != PermissionState.GRANTED) {
                call.reject("فعّل إذن الميكروفون من إعدادات التطبيق", "DENIED");
            } else begin(call);
        });
    }

    private void begin(PluginCall call) {
        Session s = new Session(call);
        active = s;
        main.removeCallbacks(unload);
        audio.execute(() -> capture(s));
        call.resolve();
    }

    private void emit(Session s, String event, String key, Object value) {
        if (active != s || destroyed) return;
        JSObject data = new JSObject();
        data.put("id", s.id);
        data.put(key, value);
        notifyListeners(event, data);
    }

    private void finish(Session s, String result, String error) {
        main.post(() -> {
            if (active != s || destroyed) return;
            if (error != null) emit(s, "error", "message", error);
            else emit(s, "final", "text", result);
            emit(s, "state", "state", "end");
            active = null;
            idle();
        });
    }

    private AudioRecord recorder() {
        int min = AudioRecord.getMinBufferSize(RATE, AudioFormat.CHANNEL_IN_MONO, AudioFormat.ENCODING_PCM_16BIT);
        for (int source : new int[]{MediaRecorder.AudioSource.VOICE_RECOGNITION, MediaRecorder.AudioSource.MIC}) {
            AudioRecord r = null;
            try {
                r = new AudioRecord(source, RATE, AudioFormat.CHANNEL_IN_MONO,
                        AudioFormat.ENCODING_PCM_16BIT, Math.max(min, FRAME * 16));
                if (r.getState() == AudioRecord.STATE_INITIALIZED) {
                    r.startRecording();
                    if (r.getRecordingState() == AudioRecord.RECORDSTATE_RECORDING) return r;
                }
            } catch (RuntimeException ignored) { }
            if (r != null) r.release();
        }
        return null;
    }

    private void capture(Session s) {
        if (active != s) return;
        short[] pcm = new short[MAX];
        AudioRecord r = null;
        int n = 0, voiced = 0, last = 0, first = -1, emptyReads = 0;
        try {
            r = recorder();
            if (r == null) throw new IllegalStateException();
            emit(s, "state", "state", "ready");
            double floor = 45;
            while (active == s && !s.stop && n < MAX) {
                int len = r.read(pcm, n, Math.min(FRAME, MAX - n));
                if (len < 0 || (len == 0 && ++emptyReads > 50)) throw new IllegalStateException();
                if (len == 0) continue;
                emptyReads = 0;
                double sum = 0;
                for (int i = n; i < n + len; i++) sum += (double) pcm[i] * pcm[i];
                double rms = Math.sqrt(sum / len);
                if (rms > Math.max(85, floor * 2.4)) {
                    if (first < 0) first = n;
                    last = n + len;
                    voiced += len;
                } else floor = Math.min(230, 0.94 * floor + 0.06 * rms);
                if ((n / FRAME) % 4 == 0) emit(s, "level", "rms", Math.min(10, rms / 240.0));
                n += len;
                if (!s.hold && (last > 0 ? n - last > RATE * 1.5 : n > RATE * 7)) break;
            }
        } catch (RuntimeException e) {
            finish(s, null, "تعذّر فتح الميكروفون. تحقق من الإذن وحاول مرة ثانية.");
            return;
        } finally {
            if (r != null) {
                try { r.stop(); } catch (RuntimeException ignored) { }
                r.release();
            }
        }
        if (active != s) return;
        if (voiced < RATE / 10 || n < RATE / 4) {
            finish(s, null, "لم أسمع كلامًا واضحًا. أعد المحاولة.");
            return;
        }
        int offset = Math.max(0, first - RATE / 3);
        int count = Math.min(n, last + RATE / 3) - offset;
        if (offset > 0) System.arraycopy(pcm, offset, pcm, 0, count);
        emit(s, "state", "state", "processing");
        main.post(() -> {
            if (active == s && !destroyed) inference.execute(() -> recognize(s, pcm, count));
        });
    }

    private void recognize(Session s, short[] pcm, int count) {
        if (active != s) return;
        if (!ready()) {
            finish(s, null, "تعذّر فتح حزمة العربية. أغلق التطبيقات الأخرى وحاول مجددًا.");
            return;
        }
        synchronized (this) {
            if (active != s) return;
            setCancelled(model, false);
        }
        try {
            byte[] result = decode(model, pcm, count, Runtime.getRuntime().availableProcessors(), s.hints);
            String text = result == null ? "" : new String(result, StandardCharsets.UTF_8).trim();
            finish(s, text, text.isEmpty() ? "لم أسمع كلامًا واضحًا. حاول مجددًا." : null);
        } catch (RuntimeException | LinkageError | OutOfMemoryError e) {
            finish(s, null, "تعذّر تحليل الصوت. جرّب جملة أقصر.");
        }
    }

    @PluginMethod
    public void stop(PluginCall call) {
        main.post(() -> {
            if (pending != null) {
                JSObject end = new JSObject();
                end.put("id", pending.getString("id", ""));
                end.put("state", "end");
                pending = null;
                notifyListeners("state", end);
            } else if (active != null) active.stop = true;
            call.resolve();
        });
    }

    private synchronized void abort() {
        pending = null;
        active = null;
        if (model != 0) setCancelled(model, true);
    }

    @PluginMethod
    public void cancel(PluginCall call) {
        main.post(() -> { abort(); idle(); call.resolve(); });
    }

    @Override protected void handleOnPause() {
        if (active != null) active.stop = true;
    }

    @Override protected void handleOnDestroy() {
        destroyed = true;
        main.removeCallbacks(unload);
        abort();
        audio.shutdown();
        inference.execute(this::freeModel);
        inference.shutdown();
    }
}
