package com.gasagent.app;

import android.Manifest;
import android.content.Context;
import android.content.Intent;
import android.content.SharedPreferences;
import android.os.Build;
import android.os.Bundle;
import android.os.Handler;
import android.os.Looper;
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
 * downloadLang({ model, onDevice }) ← { started, via: 'system'|'settings' } + أحداث dl {state: waiting|progress|scheduled|done|error, progress, code}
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
    private boolean stopping;
    private volatile PluginCall pendingMic;
    private final Handler main = new Handler(Looper.getMainLooper());
    private SpeechRecognizer probe, downloader;
    private final Runnable releaseDownload = this::closeDownload;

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
            pendingMic = call;
            requestPermissionForAlias("mic", call, "micPerm");
            return;
        }
        begin(call);
    }

    @PermissionCallback
    private void micPerm(PluginCall call) {
        // قد يرفع المستخدم إصبعه أو يغلق النافذة قبل الرد على الإذن.
        if (pendingMic != call) { call.resolve(); return; }
        pendingMic = null;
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
        sr.setRecognitionListener(new Listener(sr));
    }

    private void listen(String l) {
        ensure();
        lastPartial = "";
        if (running) {
            try { sr.cancel(); } catch (Exception ignored) { }
        }
        stopping = false;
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
        private final SpeechRecognizer owner;
        Listener(SpeechRecognizer owner) { this.owner = owner; }
        private boolean active() { return running && owner == sr; }
        @Override public void onReadyForSpeech(Bundle params) { if (active()) emitState("ready"); }
        @Override public void onBeginningOfSpeech() { if (active()) emitState("speech"); }
        @Override public void onBufferReceived(byte[] buffer) { }
        @Override public void onEndOfSpeech() { if (active()) emitState("processing"); }
        @Override public void onEvent(int eventType, Bundle params) { }

        @Override
        public void onRmsChanged(float rmsdB) {
            if (!active()) return;
            long t = System.currentTimeMillis();
            if (t - lastLevel < 70) return;
            lastLevel = t;
            JSObject o = new JSObject();
            o.put("rms", rmsdB);
            notifyListeners("level", o);
        }

        @Override
        public void onPartialResults(Bundle b) {
            if (!active()) return;
            String t = first(b);
            if (t.length() == 0) return;
            lastPartial = t;
            JSObject o = new JSObject();
            o.put("text", t);
            notifyListeners("partial", o);
        }

        @Override
        public void onResults(Bundle b) {
            if (!active()) return;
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
            if (!active()) return;
            running = false;
            // لا تطابق/مهلة بعد أن سمعنا كلامًا = نعتبره نتيجة
            if ((code == SpeechRecognizer.ERROR_NO_MATCH || code == SpeechRecognizer.ERROR_SPEECH_TIMEOUT) && lastPartial.length() > 0) {
                emitFinal(lastPartial, null);
                emitState("end");
                return;
            }
            // 12/13 = اللغة غير مدعومة/غير متوفرة: نجرّب ar-SA مرة (ونُطفئ تفضيل بلا إنترنت إن كان هو السبب)
            if ((code == 12 || code == 13) && !fellBack && !stopping) {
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
            if ((code == SpeechRecognizer.ERROR_RECOGNIZER_BUSY || code == SpeechRecognizer.ERROR_CLIENT || code == 11) && !triedFresh && !stopping) {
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
                if (pendingMic != null) {
                    pendingMic = null;
                    emitState("end");
                } else if (sr != null && running && !stopping) {
                    stopping = true;
                    sr.stopListening();
                }
            } catch (Exception ignored) {
            }
            call.resolve();
        });
    }

    @PluginMethod
    public void cancel(final PluginCall call) {
        getActivity().runOnUiThread(() -> {
            pendingMic = null;
            destroy();
            call.resolve();
        });
    }

    /* ---------- العربية بلا إنترنت ---------- */

    private static String pickArabic(List<String> list) {
        String best = null;
        int rank = AR_PREF.length + 1;
        for (String raw : list) {
            if (raw == null) continue;
            String tag = raw.replace('_', '-');
            if (!tag.equalsIgnoreCase("ar") && !tag.regionMatches(true, 0, "ar-", 0, 3)) continue;
            int n = 0;
            while (n < AR_PREF.length && !AR_PREF[n].equalsIgnoreCase(tag)) n++;
            if (n < rank) { best = tag; rank = n; }
        }
        return best;
    }

    private void installed(String model, boolean dev) {
        prefs().edit().putBoolean("offline", true).putBoolean("ondev", dev).putString("lang", model).apply();
        closeDownload();
    }

    private Intent modelIntent(String model) {
        Intent i = intentFor(model);
        i.removeExtra(RecognizerIntent.EXTRA_PREFER_OFFLINE);
        return i;
    }

    private static void dispose(SpeechRecognizer recognizer) {
        if (recognizer != null) {
            try { recognizer.destroy(); } catch (Exception ignored) { }
        }
    }

    @PluginMethod
    public void langStatus(final PluginCall call) {
        JSObject r = new JSObject();
        r.put("api", Build.VERSION.SDK_INT);
        r.put("offline", prefs().getBoolean("offline", false));
        r.put("lang", prefs().getString("lang", "ar-IQ"));
        r.put("state", "unknown");
        if (Build.VERSION.SDK_INT < 33) { call.resolve(r); return; }
        main.post(() -> {
            boolean dev = false;
            try { dev = SpeechRecognizer.isOnDeviceRecognitionAvailable(getContext()); }
            catch (Exception ignored) { }
            checkModel(call, r, dev);
        });
    }

    // بعض الأجهزة تعلن عن العربية في خدمة النظام الافتراضية فقط. نستخدم الخدمة نفسها للفحص والتنزيل.
    private void checkModel(PluginCall call, JSObject r, boolean dev) {
        if (probe != null) { call.resolve(r); return; }
        final SpeechRecognizer current;
        try {
            current = dev ? SpeechRecognizer.createOnDeviceSpeechRecognizer(getContext())
                          : SpeechRecognizer.createSpeechRecognizer(getContext());
        } catch (Exception e) {
            if (dev) checkModel(call, r, false);
            else call.resolve(r);
            return;
        }
        probe = current;
        Runnable fallback = () -> {
            if (probe != current) return;
            probe = null;
            dispose(current);
            if (dev) checkModel(call, r, false);
            else call.resolve(r);
        };
        main.postDelayed(fallback, 6000);
        try {
            String requested = call.getString("model", prefs().getString("lang", "ar-IQ"));
            current.checkRecognitionSupport(modelIntent(requested), mainExec(), new RecognitionSupportCallback() {
                @Override public void onSupportResult(RecognitionSupport s) {
                    if (probe != current) return;
                    main.removeCallbacks(fallback);
                    String inst = pickArabic(s.getInstalledOnDeviceLanguages());
                    String pend = pickArabic(s.getPendingOnDeviceLanguages());
                    String sup = pickArabic(s.getSupportedOnDeviceLanguages());
                    String model = inst != null ? inst : pend != null ? pend : sup;
                    if (model == null && dev) { fallback.run(); return; }
                    probe = null;
                    dispose(current);
                    if (inst != null) {
                        installed(inst, dev);
                        r.put("lang", inst);
                    }
                    String state = inst != null ? "installed" : pend != null ? "pending" : sup != null ? "downloadable"
                        : pickArabic(s.getOnlineLanguages()) != null ? "online" : "unsupported";
                    r.put("state", state);
                    r.put("model", model);
                    r.put("onDevice", dev);
                    r.put("offline", prefs().getBoolean("offline", false));
                    call.resolve(r);
                }

                @Override public void onError(int error) {
                    if (probe != current) return;
                    main.removeCallbacks(fallback);
                    fallback.run();
                }
            });
        } catch (Exception e) {
            main.removeCallbacks(fallback);
            fallback.run();
        }
    }

    private void closeDownload() {
        main.removeCallbacks(releaseDownload);
        SpeechRecognizer old = downloader;
        downloader = null;
        dispose(old);
    }

    // ننهي مراقبة الخدمة فقط عند غياب الأحداث. قد يستمر تنزيل النظام في الخلفية.
    private void watchDownload() {
        main.removeCallbacks(releaseDownload);
        main.postDelayed(releaseDownload, 90000);
    }

    /** أندرويد 13 لا يرسل أحداث تقدّم. نحتفظ بالمعرّف ويتابع JS الفحص حتى يثبت النموذج. */
    @PluginMethod
    public void downloadLang(final PluginCall call) {
        final String want = call.getString("model", "ar-IQ");
        final boolean dev = call.getBoolean("onDevice", true);
        main.post(() -> {
            if (Build.VERSION.SDK_INT < 33) { openSettings(call); return; }
            closeDownload();
            try {
                final SpeechRecognizer d = dev ? SpeechRecognizer.createOnDeviceSpeechRecognizer(getContext())
                                               : SpeechRecognizer.createSpeechRecognizer(getContext());
                downloader = d;
                Intent i = modelIntent(want);
                watchDownload();
                if (Build.VERSION.SDK_INT >= 34) {
                    d.triggerModelDownload(i, mainExec(), new ModelDownloadListener() {
                        @Override public void onProgress(int percent) {
                            if (d != downloader) return;
                            watchDownload();
                            dl("progress", percent);
                        }
                        @Override public void onSuccess() {
                            if (d != downloader) return;
                            installed(want, dev);
                            dl("done", 100);
                        }
                        @Override public void onScheduled() {
                            if (d != downloader) return;
                            closeDownload();
                            dl("scheduled", 0);
                        }
                        @Override public void onError(int error) {
                            if (d != downloader) return;
                            // قد تدعم الخدمة التنزيل وحده دون مستمع للأحداث.
                            if (error == SpeechRecognizer.ERROR_CANNOT_LISTEN_TO_DOWNLOAD_EVENTS) {
                                try {
                                    d.triggerModelDownload(i);
                                    dl("waiting", 0);
                                    return;
                                } catch (Exception ignored) { }
                            }
                            closeDownload();
                            dl("error", error);
                        }
                    });
                } else {
                    d.triggerModelDownload(i);
                }
                JSObject r = new JSObject();
                r.put("started", true);
                r.put("via", "system");
                call.resolve(r);
            } catch (Exception e) {
                closeDownload();
                openSettings(call);
            }
        });
    }

    private void dl(String state, int p) {
        JSObject o = new JSObject();
        o.put("state", state);
        o.put("error".equals(state) ? "code" : "progress", p);
        notifyListeners("dl", o);
    }

    @PluginMethod
    public void voiceSettings(PluginCall call) {
        main.post(() -> openSettings(call));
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
        main.removeCallbacksAndMessages(null);
        pendingMic = null;
        dispose(probe);
        probe = null;
        closeDownload();
        destroy();
    }
}
