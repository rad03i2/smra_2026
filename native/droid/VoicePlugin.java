package com.gasagent.app;

import android.Manifest;
import android.content.Intent;
import android.os.Bundle;
import android.os.Handler;
import android.os.Looper;
import android.speech.RecognitionListener;
import android.speech.RecognizerIntent;
import android.speech.SpeechRecognizer;

import com.getcapacitor.JSObject;
import com.getcapacitor.PermissionState;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;
import com.getcapacitor.annotation.Permission;
import com.getcapacitor.annotation.PermissionCallback;

import java.util.ArrayList;

/** خدمة التعرّف الافتراضية للهاتف. لا يبدأ أي عمل صوتي قبل ضغط الميكروفون. */
@CapacitorPlugin(name = "Voice", permissions = {
    @Permission(alias = "mic", strings = { Manifest.permission.RECORD_AUDIO })
})
public class VoicePlugin extends Plugin {
    private final Handler main = new Handler(Looper.getMainLooper());
    private PluginCall pending;
    private Session active;
    private boolean destroyed;
    private String language = "ar-IQ";

    @PluginMethod
    public void start(PluginCall call) {
        main.post(() -> {
            if (destroyed || pending != null || active != null) {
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
            if (getPermissionState("mic") == PermissionState.GRANTED) begin(call);
            else call.reject("فعّل إذن الميكروفون من إعدادات التطبيق", "DENIED");
        });
    }

    private void begin(PluginCall call) {
        try {
            if (SpeechRecognizer.isRecognitionAvailable(getContext())) {
                boolean offline = Boolean.TRUE.equals(call.getBoolean("preferOffline", false));
                listen(call.getString("id", ""), offline ? "ar-IQ" : language, false, offline);
                call.resolve();
                return;
            }
        } catch (RuntimeException e) { close(); }
        call.reject("تعذّر تشغيل خدمة التعرّف على الكلام. تحقّق من إعدادات الصوت في الهاتف.", "UNAVAILABLE");
    }

    private void listen(String id, String lang, boolean retry, boolean preferOffline) {
        Intent intent = new Intent(RecognizerIntent.ACTION_RECOGNIZE_SPEECH);
        intent.putExtra(RecognizerIntent.EXTRA_LANGUAGE_MODEL, RecognizerIntent.LANGUAGE_MODEL_FREE_FORM);
        intent.putExtra(RecognizerIntent.EXTRA_LANGUAGE, lang);
        intent.putExtra(RecognizerIntent.EXTRA_PARTIAL_RESULTS, true);
        if (preferOffline) intent.putExtra(RecognizerIntent.EXTRA_PREFER_OFFLINE, true);
        intent.putExtra(RecognizerIntent.EXTRA_MAX_RESULTS, 1);
        intent.putExtra(RecognizerIntent.EXTRA_CALLING_PACKAGE, getContext().getPackageName());
        intent.putExtra(RecognizerIntent.EXTRA_SPEECH_INPUT_COMPLETE_SILENCE_LENGTH_MILLIS, 1500);
        Session s = new Session(id, lang, retry, preferOffline);
        active = s;
        s.phone.setRecognitionListener(s);
        main.postDelayed(s.timeout, 30000);
        s.phone.startListening(intent);
    }

    private void close() {
        Session s = active;
        active = null;
        if (s == null) return;
        main.removeCallbacks(s.timeout);
        try { s.phone.destroy(); } catch (RuntimeException ignored) { }
    }

    private void emit(String id, String event, String key, Object value) {
        JSObject data = new JSObject();
        data.put("id", id);
        data.put(key, value);
        notifyListeners(event, data);
    }

    private static String text(Bundle b) {
        ArrayList<String> items = b == null ? null : b.getStringArrayList(SpeechRecognizer.RESULTS_RECOGNITION);
        return items == null || items.isEmpty() || items.get(0) == null ? "" : items.get(0).trim();
    }

    // لكل ضغطة مستمع مستقل حتى لا تختلط ردود الضغطتين عند الإلغاء والإعادة.
    private final class Session implements RecognitionListener {
        final SpeechRecognizer phone = SpeechRecognizer.createSpeechRecognizer(getContext());
        final String id, lang;
        final boolean retry, preferOffline;
        final Runnable timeout = () -> onError(SpeechRecognizer.ERROR_SPEECH_TIMEOUT);
        String partial = "";
        boolean stopping;
        long lastLevel;

        Session(String id, String lang, boolean retry, boolean preferOffline) {
            this.id = id;
            this.lang = lang;
            this.retry = retry;
            this.preferOffline = preferOffline;
        }

        @Override public void onReadyForSpeech(Bundle b) {
            if (active == this && !stopping) emit(id, "state", "state", "ready");
        }
        @Override public void onBeginningOfSpeech() {
            if (active == this && !stopping) emit(id, "state", "state", "speech");
        }
        @Override public void onBufferReceived(byte[] buffer) {}
        @Override public void onEvent(int eventType, Bundle b) {}
        @Override public void onEndOfSpeech() {
            if (active != this || stopping) return;
            stopping = true;
            emit(id, "state", "state", "processing");
        }
        @Override public void onRmsChanged(float rms) {
            if (active != this || stopping) return;
            long now = System.currentTimeMillis();
            if (now - lastLevel < 80) return;
            lastLevel = now;
            emit(id, "level", "rms", rms);
        }
        @Override public void onPartialResults(Bundle b) {
            if (active != this) return;
            String t = text(b);
            if (t.isEmpty() || t.equals(partial)) return;
            partial = t;
            emit(id, "partial", "text", t);
        }

        void finish(String t) {
            if (!preferOffline) language = lang;
            close();
            emit(id, "final", "text", t);
            emit(id, "state", "state", "end");
        }

        @Override public void onResults(Bundle b) {
            if (active != this) return;
            String t = text(b);
            if (t.isEmpty()) onError(SpeechRecognizer.ERROR_NO_MATCH);
            else finish(t);
        }

        @Override public void onError(int code) {
            if (active != this) return;
            if (!partial.isEmpty() && (code == SpeechRecognizer.ERROR_NO_MATCH || code == SpeechRecognizer.ERROR_SPEECH_TIMEOUT)) {
                finish(partial);
                return;
            }
            close();
            // بعض خدمات الهاتف لا تدعم رمز العراق. نجرّب بديلًا عربيًا مرة واحدة فقط.
            if (!retry && !stopping && partial.isEmpty() && (code == 12 || code == 13)) {
                try {
                    listen(id, "ar-IQ".equals(lang) ? "ar-SA" : "ar-IQ", true, preferOffline);
                    return;
                } catch (RuntimeException e) { close(); }
            }
            JSObject error = new JSObject();
            error.put("id", id);
            error.put("code", code);
            error.put("message", message(code));
            notifyListeners("error", error);
            emit(id, "state", "state", "end");
        }
    }

    private static String message(int code) {
        switch (code) {
            case SpeechRecognizer.ERROR_NETWORK:
            case SpeechRecognizer.ERROR_NETWORK_TIMEOUT: return "تحقّق من اتصال الإنترنت لخدمة الصوت في الهاتف";
            case SpeechRecognizer.ERROR_SPEECH_TIMEOUT:
            case SpeechRecognizer.ERROR_NO_MATCH: return "لم أسمع كلامًا واضحًا. حاول مجددًا.";
            case SpeechRecognizer.ERROR_RECOGNIZER_BUSY: return "الميكروفون مشغول، حاول مرة أخرى";
            case SpeechRecognizer.ERROR_INSUFFICIENT_PERMISSIONS: return "فعّل إذن الميكروفون من إعدادات التطبيق";
            case 12:
            case 13: return "العربية غير متاحة في خدمة الصوت في الهاتف";
            default: return "تعذّر التعرّف على الكلام، حاول مرة أخرى";
        }
    }

    @PluginMethod
    public void stop(PluginCall call) {
        main.post(() -> {
            if (pending != null) {
                String id = pending.getString("id", "");
                pending = null;
                emit(id, "state", "state", "end");
            } else if (active != null && !active.stopping) {
                Session s = active;
                s.onEndOfSpeech();
                try { s.phone.stopListening(); }
                catch (RuntimeException e) { s.onError(SpeechRecognizer.ERROR_CLIENT); }
            }
            call.resolve();
        });
    }

    @PluginMethod
    public void cancel(PluginCall call) {
        main.post(() -> {
            pending = null;
            close();
            call.resolve();
        });
    }

    @Override protected void handleOnPause() {
        if (active != null) {
            String id = active.id;
            close();
            emit(id, "state", "state", "end");
        }
    }

    @Override protected void handleOnDestroy() {
        destroyed = true;
        pending = null;
        close();
    }
}
