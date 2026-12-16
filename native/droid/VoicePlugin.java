package com.gasagent.app;

import android.Manifest;
import android.content.Intent;
import android.os.Build;
import android.os.Bundle;
import android.speech.RecognitionListener;
import android.speech.RecognizerIntent;
import android.speech.SpeechRecognizer;

import com.getcapacitor.JSArray;
import com.getcapacitor.JSObject;
import com.getcapacitor.PermissionState;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;
import com.getcapacitor.annotation.Permission;
import com.getcapacitor.annotation.PermissionCallback;

import java.util.ArrayList;

/**
 * الإدخال الصوتي لشريط «سجّل» (القسم 9.9) بـ SpeechRecognizer الأصلي. من JS: Capacitor.Plugins.Voice
 * available() ← { available, onDevice }
 * start({ lang: 'ar-IQ' }) يطلب إذن الميكروفون أول مرة فقط، ثم يبدأ الاستماع (احتياطًا ar-SA إن لم تُدعم اللغة).
 * stop() ينهي ويُرجع النتيجة، cancel() يلغي.
 * الأحداث: partial {text} · final {text, alts[]} · level {rms} · state {state: ready|speech|end} · error {code, message}
 */
@CapacitorPlugin(name = "Voice", permissions = {
    @Permission(alias = "mic", strings = { Manifest.permission.RECORD_AUDIO })
})
public class VoicePlugin extends Plugin {
    private SpeechRecognizer sr;
    private String lang = "ar-IQ";
    private boolean fellBack = false;
    private long lastLevel = 0;

    @PluginMethod
    public void available(PluginCall call) {
        JSObject r = new JSObject();
        boolean ok = false, dev = false;
        try {
            ok = SpeechRecognizer.isRecognitionAvailable(getContext());
            if (Build.VERSION.SDK_INT >= 31) dev = SpeechRecognizer.isOnDeviceRecognitionAvailable(getContext());
        } catch (Exception ignored) {
        }
        r.put("available", ok);
        r.put("onDevice", dev);
        r.put("permission", getPermissionState("mic") == PermissionState.GRANTED ? "granted" : "prompt");
        call.resolve(r);
    }

    @PluginMethod
    public void start(PluginCall call) {
        if (getPermissionState("mic") != PermissionState.GRANTED) {
            requestPermissionForAlias("mic", call, "micPerm");
            return;
        }
        begin(call);
    }

    @PermissionCallback
    private void micPerm(PluginCall call) {
        if (getPermissionState("mic") == PermissionState.GRANTED) begin(call);
        else call.reject("لم يُسمح باستعمال الميكروفون", "DENIED");
    }

    private void begin(final PluginCall call) {
        lang = call.getString("lang", "ar-IQ");
        fellBack = false;
        getActivity().runOnUiThread(() -> {
            try {
                if (!SpeechRecognizer.isRecognitionAvailable(getContext())) {
                    call.reject("التعرف على الكلام غير متوفر في هذا الهاتف", "UNAVAILABLE");
                    return;
                }
                listen(lang);
                call.resolve();
            } catch (Exception e) {
                call.reject("voice: " + e.getMessage());
            }
        });
    }

    private Intent intentFor(String l) {
        Intent i = new Intent(RecognizerIntent.ACTION_RECOGNIZE_SPEECH);
        i.putExtra(RecognizerIntent.EXTRA_LANGUAGE_MODEL, RecognizerIntent.LANGUAGE_MODEL_FREE_FORM);
        i.putExtra(RecognizerIntent.EXTRA_LANGUAGE, l);
        i.putExtra(RecognizerIntent.EXTRA_LANGUAGE_PREFERENCE, l);
        i.putExtra(RecognizerIntent.EXTRA_PARTIAL_RESULTS, true);
        i.putExtra(RecognizerIntent.EXTRA_MAX_RESULTS, 3);
        i.putExtra(RecognizerIntent.EXTRA_CALLING_PACKAGE, getContext().getPackageName());
        i.putExtra(RecognizerIntent.EXTRA_SPEECH_INPUT_COMPLETE_SILENCE_LENGTH_MILLIS, 2000);
        return i;
    }

    // يُستدعى على خيط الواجهة فقط
    private void listen(String l) {
        destroy();
        sr = SpeechRecognizer.createSpeechRecognizer(getContext());
        sr.setRecognitionListener(new Listener());
        sr.startListening(intentFor(l));
    }

    private void destroy() {
        if (sr != null) {
            try {
                sr.cancel();
                sr.destroy();
            } catch (Exception ignored) {
            }
            sr = null;
        }
    }

    private static String first(Bundle b) {
        if (b == null) return "";
        ArrayList<String> a = b.getStringArrayList(SpeechRecognizer.RESULTS_RECOGNITION);
        return a != null && a.size() > 0 && a.get(0) != null ? a.get(0) : "";
    }

    private void emitState(String s) {
        JSObject o = new JSObject();
        o.put("state", s);
        notifyListeners("state", o);
    }

    private class Listener implements RecognitionListener {
        @Override public void onReadyForSpeech(Bundle params) { emitState("ready"); }
        @Override public void onBeginningOfSpeech() { emitState("speech"); }
        @Override public void onBufferReceived(byte[] buffer) { }
        @Override public void onEndOfSpeech() { emitState("processing"); }
        @Override public void onEvent(int eventType, Bundle params) { }

        @Override
        public void onRmsChanged(float rmsdB) {
            long t = System.currentTimeMillis();
            if (t - lastLevel < 70) return;
            lastLevel = t;
            JSObject o = new JSObject();
            o.put("rms", rmsdB);
            notifyListeners("level", o);
        }

        @Override
        public void onPartialResults(Bundle b) {
            String t = first(b);
            if (t.length() == 0) return;
            JSObject o = new JSObject();
            o.put("text", t);
            notifyListeners("partial", o);
        }

        @Override
        public void onResults(Bundle b) {
            JSObject o = new JSObject();
            o.put("text", first(b));
            JSArray alts = new JSArray();
            ArrayList<String> a = b != null ? b.getStringArrayList(SpeechRecognizer.RESULTS_RECOGNITION) : null;
            if (a != null) for (String s : a) alts.put(s);
            o.put("alts", alts);
            o.put("lang", lang);
            notifyListeners("final", o);
            emitState("end");
            destroy();
        }

        @Override
        public void onError(int code) {
            // 12 = ERROR_LANGUAGE_NOT_SUPPORTED، 13 = ERROR_LANGUAGE_UNAVAILABLE (أندرويد 12+): نجرّب ar-SA مرة واحدة
            if ((code == 12 || code == 13) && !fellBack && !"ar-SA".equals(lang)) {
                fellBack = true;
                lang = "ar-SA";
                try {
                    listen(lang);
                    return;
                } catch (Exception ignored) {
                }
            }
            JSObject o = new JSObject();
            o.put("code", code);
            o.put("message", message(code));
            notifyListeners("error", o);
            emitState("end");
            destroy();
        }
    }

    private static String message(int code) {
        switch (code) {
            case SpeechRecognizer.ERROR_NO_MATCH: return "لم أسمع كلامًا واضحًا";
            case SpeechRecognizer.ERROR_SPEECH_TIMEOUT: return "لم أسمع شيئًا";
            case SpeechRecognizer.ERROR_NETWORK:
            case SpeechRecognizer.ERROR_NETWORK_TIMEOUT: return "التعرف يحتاج إنترنت — نزّل العربية للعمل بلا إنترنت";
            case SpeechRecognizer.ERROR_AUDIO: return "خطأ في الميكروفون";
            case SpeechRecognizer.ERROR_INSUFFICIENT_PERMISSIONS: return "لا إذن للميكروفون";
            case SpeechRecognizer.ERROR_RECOGNIZER_BUSY: return "الميكروفون مشغول، حاول مرة أخرى";
            case 12:
            case 13: return "العربية غير متوفرة في خدمة التعرف";
            default: return "تعذّر التعرف على الكلام (" + code + ")";
        }
    }

    @PluginMethod
    public void stop(final PluginCall call) {
        getActivity().runOnUiThread(() -> {
            try {
                if (sr != null) sr.stopListening();
            } catch (Exception ignored) {
            }
            call.resolve();
        });
    }

    @PluginMethod
    public void cancel(final PluginCall call) {
        getActivity().runOnUiThread(() -> {
            destroy();
            call.resolve();
        });
    }

    @Override
    protected void handleOnDestroy() {
        destroy();
    }
}
