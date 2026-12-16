package com.gasagent.app;

import android.Manifest;
import android.content.Context;
import android.content.Intent;
import android.content.SharedPreferences;
import android.os.Build;
import android.os.Bundle;
import android.provider.Settings;
import android.speech.ModelDownloadListener;
import android.speech.RecognitionListener;
import android.speech.RecognitionSupport;
import android.speech.RecognitionSupportCallback;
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
import java.util.List;
import java.util.concurrent.Executor;

/**
 * الإدخال الصوتي لشريط «سجّل» بـ SpeechRecognizer الأصلي. من JS: Capacitor.Plugins.Voice
 *
 * السرعة: المعرّف يُنشأ مسبقًا (prepare) ويُعاد استعماله بين المرات بدل إنشائه مع كل ضغطة،
 * واللغة التي نجحت تُحفظ فلا نعيد تجربة ar-IQ الفاشلة كل مرة.
 * بلا إنترنت: إن كانت العربية منزّلة على الجهاز نستعمل المعرّف على الجهاز (أندرويد 12+) أو EXTRA_PREFER_OFFLINE.
 *
 * available() ← { available, onDevice, permission }
 * prepare() يجهّز المعرّف مسبقًا (لا يطلب إذنًا ولا يفتح الميكروفون)
 * start({ lang }) يطلب إذن الميكروفون أول مرة فقط، ثم يستمع فورًا. stop() ينهي ويُرجع النتيجة، cancel() يلغي.
 * langStatus() ← { api, state: installed|pending|downloadable|online|unsupported|unknown, lang, offline }
 * downloadLang() ← { started, via: 'system'|'settings' } + أحداث dl {state: progress|done|error, progress}
 * الأحداث: partial {text} · final {text, alts[]} · level {rms} · state {state: ready|speech|processing|end} · error {code, message}
 */
@CapacitorPlugin(name = "Voice", permissions = {
    @Permission(alias = "mic", strings = { Manifest.permission.RECORD_AUDIO })
})
public class VoicePlugin extends Plugin {
    private static final String PREFS = "gas.voice";
    // ترتيب تفضيل اللهجات حين نبحث عن نموذج عربي على الجهاز
    private static final String[] AR_PREF = { "ar-IQ", "ar-SA", "ar-x-gulf", "ar-KW", "ar-AE", "ar-JO", "ar-x-levant", "ar-EG", "ar" };

    private SpeechRecognizer sr;
    private boolean srOnDevice = false;
    private String lang = "ar-IQ";
    private boolean fellBack = false;
    private boolean triedFresh = false;
    private long lastLevel = 0;
    private String lastPartial = "";
    private boolean running = false;

    private SharedPreferences prefs() { return getContext().getSharedPreferences(PREFS, Context.MODE_PRIVATE); }
    private Executor mainExec() { return getContext().getMainExecutor(); }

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
        r.put("offline", prefs().getBoolean("offline", false));
        r.put("lang", prefs().getString("lang", "ar-IQ"));
        r.put("permission", getPermissionState("mic") == PermissionState.GRANTED ? "granted" : "prompt");
        call.resolve(r);
    }

    /** يجهّز المعرّف مسبقًا حتى يبدأ الاستماع لحظة الضغط */
    @PluginMethod
    public void prepare(final PluginCall call) {
        getActivity().runOnUiThread(() -> {
            try {
                ensure();
            } catch (Exception ignored) {
            }
            call.resolve();
        });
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
        // اللغة التي نجحت سابقًا (مثل ar-SA إن لم تُدعم ar-IQ) تُستعمل مباشرة
        lang = prefs().getString("lang", call.getString("lang", "ar-IQ"));
        fellBack = false;
        triedFresh = false;
        getActivity().runOnUiThread(() -> {
            try {
                if (!SpeechRecognizer.isRecognitionAvailable(getContext()) && !onDeviceWanted()) {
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

    private boolean onDeviceWanted() {
        return Build.VERSION.SDK_INT >= 31 && prefs().getBoolean("ondev", false) && SpeechRecognizer.isOnDeviceRecognitionAvailable(getContext());
    }

    private Intent intentFor(String l) {
        Intent i = new Intent(RecognizerIntent.ACTION_RECOGNIZE_SPEECH);
        i.putExtra(RecognizerIntent.EXTRA_LANGUAGE_MODEL, RecognizerIntent.LANGUAGE_MODEL_FREE_FORM);
        i.putExtra(RecognizerIntent.EXTRA_LANGUAGE, l);
        i.putExtra(RecognizerIntent.EXTRA_LANGUAGE_PREFERENCE, l);
        i.putExtra(RecognizerIntent.EXTRA_PARTIAL_RESULTS, true);
        i.putExtra(RecognizerIntent.EXTRA_MAX_RESULTS, 3);
        i.putExtra(RecognizerIntent.EXTRA_CALLING_PACKAGE, getContext().getPackageName());
        i.putExtra(RecognizerIntent.EXTRA_SPEECH_INPUT_COMPLETE_SILENCE_LENGTH_MILLIS, 1500);
        i.putExtra(RecognizerIntent.EXTRA_SPEECH_INPUT_POSSIBLY_COMPLETE_SILENCE_LENGTH_MILLIS, 1200);
        if (prefs().getBoolean("offline", false)) i.putExtra(RecognizerIntent.EXTRA_PREFER_OFFLINE, true);
        return i;
    }

    // يُستدعى على خيط الواجهة فقط: ينشئ المعرّف مرة ويعيد استعماله
    private void ensure() {
        boolean wantDev = onDeviceWanted();
        if (sr != null && srOnDevice == wantDev) return;
        destroy();
        if (wantDev && Build.VERSION.SDK_INT >= 31) {
            sr = SpeechRecognizer.createOnDeviceSpeechRecognizer(getContext());
            srOnDevice = true;
        } else {
            sr = SpeechRecognizer.createSpeechRecognizer(getContext());
            srOnDevice = false;
        }
        sr.setRecognitionListener(new Listener());
    }

    private void listen(String l) {
        ensure();
        lastPartial = "";
        if (running) {
            try { sr.cancel(); } catch (Exception ignored) { }
        }
        running = true;
        sr.startListening(intentFor(l));
    }

    private void destroy() {
        running = false;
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

    private void emitFinal(String text, ArrayList<String> a) {
        JSObject o = new JSObject();
        o.put("text", text);
        JSArray alts = new JSArray();
        if (a != null) for (String s : a) alts.put(s);
        o.put("alts", alts);
        o.put("lang", lang);
        notifyListeners("final", o);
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
            lastPartial = t;
            JSObject o = new JSObject();
            o.put("text", t);
            notifyListeners("partial", o);
        }

        @Override
        public void onResults(Bundle b) {
            running = false;
            String t = first(b);
            // بعض الهواتف ترجع نتيجة نهائية فارغة بعد كلمات جزئية: نُبقي ما سُمع
            if (t.length() == 0) t = lastPartial;
            emitFinal(t, b != null ? b.getStringArrayList(SpeechRecognizer.RESULTS_RECOGNITION) : null);
            emitState("end");
            // نُبقي المعرّف للمرة القادمة (أسرع)؛ نحفظ اللغة التي نجحت
            prefs().edit().putString("lang", lang).apply();
        }

        @Override
        public void onError(int code) {
            running = false;
            // لا تطابق/مهلة بعد أن سمعنا كلامًا = نعتبره نتيجة
            if ((code == SpeechRecognizer.ERROR_NO_MATCH || code == SpeechRecognizer.ERROR_SPEECH_TIMEOUT) && lastPartial.length() > 0) {
                emitFinal(lastPartial, null);
                emitState("end");
                return;
            }
            // 12/13 = اللغة غير مدعومة/غير متوفرة: نجرّب ar-SA مرة (ونُطفئ تفضيل بلا إنترنت إن كان هو السبب)
            if ((code == 12 || code == 13) && !fellBack) {
                fellBack = true;
                if (prefs().getBoolean("offline", false) || srOnDevice) {
                    prefs().edit().putBoolean("offline", false).putBoolean("ondev", false).apply();
                } else if (!"ar-SA".equals(lang)) {
                    lang = "ar-SA";
                }
                try {
                    destroy();
                    listen(lang);
                    return;
                } catch (Exception ignored) {
                }
            }
            // المعرّف المعاد استعماله علق (مشغول/خطأ عميل): ننشئ واحدًا جديدًا ونعيد مرة
            if ((code == SpeechRecognizer.ERROR_RECOGNIZER_BUSY || code == SpeechRecognizer.ERROR_CLIENT || code == 11) && !triedFresh) {
                triedFresh = true;
                try {
                    destroy();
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
            case SpeechRecognizer.ERROR_NETWORK_TIMEOUT: return "لا إنترنت — نزّل العربية من الإعدادات ليعمل الصوت بلا إنترنت";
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
                if (sr != null && running) sr.stopListening();
            } catch (Exception ignored) {
            }
            call.resolve();
        });
    }

    @PluginMethod
    public void cancel(final PluginCall call) {
        getActivity().runOnUiThread(() -> {
            running = false;
            try {
                if (sr != null) sr.cancel();
            } catch (Exception ignored) {
            }
            call.resolve();
        });
    }

    /* ---------- العربية بلا إنترنت ---------- */

    private static String pickArabic(List<String> list) {
        if (list == null || list.isEmpty()) return null;
        for (String p : AR_PREF) {
            for (String s : list) if (s != null && s.equalsIgnoreCase(p)) return s;
        }
        for (String s : list) if (s != null && s.toLowerCase().startsWith("ar")) return s;
        return null;
    }

    /** حالة نموذج العربية على الجهاز (أندرويد 13+ يعطي جوابًا دقيقًا؛ الأقدم = unknown) */
    @PluginMethod
    public void langStatus(final PluginCall call) {
        final JSObject r = new JSObject();
        r.put("api", Build.VERSION.SDK_INT);
        r.put("offline", prefs().getBoolean("offline", false));
        r.put("lang", prefs().getString("lang", "ar-IQ"));
        if (Build.VERSION.SDK_INT < 33) {
            r.put("state", "unknown");
            call.resolve(r);
            return;
        }
        getActivity().runOnUiThread(() -> {
            final boolean dev = SpeechRecognizer.isOnDeviceRecognitionAvailable(getContext());
            final SpeechRecognizer probe;
            try {
                probe = dev ? SpeechRecognizer.createOnDeviceSpeechRecognizer(getContext()) : SpeechRecognizer.createSpeechRecognizer(getContext());
            } catch (Exception e) {
                r.put("state", "unknown");
                call.resolve(r);
                return;
            }
            probe.checkRecognitionSupport(intentFor("ar-IQ"), mainExec(), new RecognitionSupportCallback() {
                @Override
                public void onSupportResult(RecognitionSupport s) {
                    String inst = pickArabic(s.getInstalledOnDeviceLanguages());
                    String pend = pickArabic(s.getPendingOnDeviceLanguages());
                    String sup = pickArabic(s.getSupportedOnDeviceLanguages());
                    String onl = pickArabic(s.getOnlineLanguages());
                    String st;
                    if (inst != null) {
                        st = "installed";
                        // منزّلة: نستعمل التعرف على الجهاز (أسرع وبلا إنترنت) بلهجة النموذج المنزّل
                        prefs().edit().putBoolean("offline", true).putBoolean("ondev", dev).putString("lang", inst).apply();
                        r.put("lang", inst);
                    } else if (pend != null) st = "pending";
                    else if (sup != null) st = "downloadable";
                    else if (onl != null) st = "online";
                    else st = "unsupported";
                    r.put("state", st);
                    r.put("model", inst != null ? inst : pend != null ? pend : sup);
                    r.put("onDevice", dev);
                    r.put("offline", prefs().getBoolean("offline", false));
                    try { probe.destroy(); } catch (Exception ignored) { }
                    call.resolve(r);
                }

                @Override
                public void onError(int error) {
                    r.put("state", "unknown");
                    r.put("error", error);
                    try { probe.destroy(); } catch (Exception ignored) { }
                    call.resolve(r);
                }
            });
        });
    }

    /** ينزّل نموذج العربية على الجهاز (أندرويد 13+)، وإلا يفتح إعدادات الإدخال الصوتي */
    @PluginMethod
    public void downloadLang(final PluginCall call) {
        final String want = call.getString("model", "ar-IQ");
        if (Build.VERSION.SDK_INT >= 33 && SpeechRecognizer.isOnDeviceRecognitionAvailable(getContext())) {
            getActivity().runOnUiThread(() -> {
                try {
                    final SpeechRecognizer d = SpeechRecognizer.createOnDeviceSpeechRecognizer(getContext());
                    Intent i = intentFor(want);
                    i.removeExtra(RecognizerIntent.EXTRA_PREFER_OFFLINE);
                    if (Build.VERSION.SDK_INT >= 34) {
                        d.triggerModelDownload(i, mainExec(), new ModelDownloadListener() {
                            @Override public void onProgress(int completedPercent) { dl("progress", completedPercent); }
                            @Override public void onSuccess() {
                                prefs().edit().putBoolean("offline", true).putBoolean("ondev", true).putString("lang", want).apply();
                                dl("done", 100);
                                try { d.destroy(); } catch (Exception ignored) { }
                            }
                            @Override public void onScheduled() { dl("scheduled", 0); }
                            @Override public void onError(int error) { dl("error", error); try { d.destroy(); } catch (Exception ignored) { } }
                        });
                    } else {
                        d.triggerModelDownload(i);
                    }
                    JSObject r = new JSObject();
                    r.put("started", true);
                    r.put("via", "system");
                    call.resolve(r);
                } catch (Exception e) {
                    openSettings(call);
                }
            });
            return;
        }
        openSettings(call);
    }

    private void dl(String state, int p) {
        JSObject o = new JSObject();
        o.put("state", state);
        o.put("progress", p);
        notifyListeners("dl", o);
    }

    private void openSettings(PluginCall call) {
        JSObject r = new JSObject();
        r.put("started", false);
        try {
            Intent i = new Intent(Settings.ACTION_VOICE_INPUT_SETTINGS);
            i.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
            getContext().startActivity(i);
            r.put("via", "settings");
        } catch (Exception e) {
            try {
                Intent i = new Intent(Settings.ACTION_SETTINGS);
                i.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
                getContext().startActivity(i);
                r.put("via", "settings");
            } catch (Exception e2) {
                r.put("via", "none");
            }
        }
        call.resolve(r);
    }

    @Override
    protected void handleOnDestroy() {
        destroy();
    }
}
