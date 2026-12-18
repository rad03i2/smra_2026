package com.gasagent.app;

import android.content.Intent;
import android.content.Context;
import android.content.SharedPreferences;
import android.os.Handler;
import android.os.Looper;
import android.speech.tts.TextToSpeech;
import android.speech.tts.UtteranceProgressListener;
import android.speech.tts.Voice;
import com.getcapacitor.JSObject;
import com.getcapacitor.JSArray;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;
import java.util.Locale;
import java.util.Set;
import java.util.ArrayList;
import java.util.Collections;

/** Lazy Android TTS, only an installed Arabic voice that reports no network requirement.
 * No bundled model, no remote assistant, no microphone, no disk files. */
@CapacitorPlugin(name = "AssistantSpeech")
public class AssistantSpeechPlugin extends Plugin {
    private final Handler main = new Handler(Looper.getMainLooper());
    private TextToSpeech tts;
    private final ArrayList<PluginCall> waiters = new ArrayList<>();
    private boolean initializing, destroyed, ready;
    private int generation;
    private PluginCall utterance;
    private String utteranceId, locale = "", selected = "";
    private final ArrayList<Voice> availableVoices = new ArrayList<>();
    private int sequence;
    private Runnable speechTimeout;
    private Runnable initTimeout;

    private void answer(PluginCall call, String state) {
        JSObject r = new JSObject();
        r.put("state", state);
        r.put("locale", locale);
        if ("ready".equals(state) || "no_arabic_voice".equals(state)) {
            JSArray list = new JSArray();
            for (Voice v : availableVoices) {
                JSObject row = new JSObject();
                row.put("id", v.getName());
                row.put("locale", v.getLocale().toLanguageTag());
                row.put("country", v.getLocale().getDisplayCountry(new Locale("ar")));
                row.put("quality", v.getQuality());
                list.put(row);
            }
            r.put("voices", list);
            r.put("selected", selected);
            r.put("preferred", prefs().getString("voice", ""));
        }
        call.resolve(r);
    }

    private void ensure(PluginCall call) {
        if (destroyed) { answer(call, "unavailable"); return; }
        if (ready && tts != null) { answer(call, "ready"); return; }
        waiters.add(call);
        if (initializing) return;
        initializing = true;
        final int gen = ++generation;
        try {
            if (tts != null) { try { tts.shutdown(); } catch (RuntimeException ignored) {} tts = null; }
            tts = new TextToSpeech(getContext().getApplicationContext(), status ->
                main.post(() -> initialized(gen, status)));
            initTimeout = () -> initialized(gen, TextToSpeech.ERROR);
            main.postDelayed(initTimeout, 5000);
        } catch (RuntimeException e) {
            initialized(gen, TextToSpeech.ERROR);
        }
    }

    private SharedPreferences prefs() {
        return getContext().getSharedPreferences("assistant_speech", Context.MODE_PRIVATE);
    }
    private int score(Voice v) {
        // Prioritize quality. Iraqi locale is the tie breaker, not a promise of that accent.
        return v.getQuality() * 10 - v.getLatency() / 4 +
            ("IQ".equalsIgnoreCase(v.getLocale().getCountry()) ? 50 : 0);
    }
    private boolean useVoice(Voice v) {
        if (tts.setVoice(v) != TextToSpeech.SUCCESS) return false;
        Voice chosen = tts.getVoice();
        if (chosen == null || chosen.isNetworkConnectionRequired() || !v.getName().equals(chosen.getName())) return false;
        locale = v.getLocale().toLanguageTag();
        selected = v.getName();
        tts.setSpeechRate(0.97f);
        tts.setPitch(1.0f);
        return true;
    }
    private boolean choose(String preferred, boolean fallback) {
        if (!preferred.isEmpty()) {
            for (Voice v : availableVoices) if (preferred.equals(v.getName())) {
                if (useVoice(v)) return true;
                break;
            }
            if (!fallback) return false;
        }
        for (Voice v : availableVoices) if (useVoice(v)) return true;
        return false;
    }

    private void initialized(int gen, int status) {
        if (destroyed || gen != generation || !initializing) return;
        initializing = false;
        if (initTimeout != null) main.removeCallbacks(initTimeout);
        boolean ok = false;
        availableVoices.clear(); selected = "";
        if (status == TextToSpeech.SUCCESS && tts != null) {
            try {
                Set<Voice> voices = tts.getVoices();
                if (voices != null) for (Voice v : voices) {
                    if (v == null || v.getLocale() == null || !"ar".equals(v.getLocale().getLanguage())
                            || v.isNetworkConnectionRequired()
                            || (v.getFeatures() != null && v.getFeatures().contains(TextToSpeech.Engine.KEY_FEATURE_NOT_INSTALLED))) continue;
                    availableVoices.add(v);
                }
                Collections.sort(availableVoices, (a,b) -> {
                    int byScore = Integer.compare(score(b), score(a));
                    return byScore != 0 ? byScore : a.getName().compareTo(b.getName());
                });
                if (choose(prefs().getString("voice", ""), true)) {
                    tts.setOnUtteranceProgressListener(new UtteranceProgressListener() {
                        @Override public void onStart(String id) {}
                        @Override public void onDone(String id) { main.post(() -> finished(id, "done")); }
                        @Override public void onError(String id) { main.post(() -> finished(id, "error")); }
                        @Override public void onStop(String id, boolean interrupted) { main.post(() -> finished(id, "stopped")); }
                    });
                    ok = true;
                }
            } catch (RuntimeException ignored) {}
        }
        ready = ok;
        if (!ok && tts != null) {
            try { tts.shutdown(); } catch (RuntimeException ignored) {}
            tts = null; locale = ""; selected = ""; availableVoices.clear();
        }
        ArrayList<PluginCall> calls = new ArrayList<>(waiters);
        waiters.clear();
        for (PluginCall c : calls) answer(c, ok ? "ready" : "no_arabic_voice");
    }

    @PluginMethod public void prepare(PluginCall call) { main.post(() -> ensure(call)); }

    @PluginMethod public void selectVoice(PluginCall call) {
        main.post(() -> {
            if (!ready || destroyed || tts == null) { answer(call, "no_arabic_voice"); return; }
            String id = call.getString("id", "");
            boolean listed = id.isEmpty();
            for (Voice v : availableVoices) if (id.equals(v.getName())) listed = true;
            if (!listed) { answer(call, "unavailable"); return; }
            stopCurrent();
            try {
                if (choose(id, false)) {
                    prefs().edit().putString("voice", id).apply();
                    answer(call, "ready");
                    return;
                }
            } catch (RuntimeException ignored) {}
            // A failed setVoice may have changed the current engine voice. Restore a known local voice.
            try { ready = choose(prefs().getString("voice", ""), true); }
            catch (RuntimeException ignored) { ready = false; }
            answer(call, "unavailable");
        });
    }

    @PluginMethod public void speak(PluginCall call) {
        main.post(() -> {
            String text = call.getString("text", "").trim();
            if (!ready || destroyed || tts == null) { answer(call, "no_arabic_voice"); return; }
            if (text.isEmpty() || text.length()>1500) { answer(call, "error"); return; }
            stopCurrent();
            utterance = call;
            utteranceId = "assistant-" + (++sequence);
            final String id = utteranceId;
            try {
                if (tts.speak(text, TextToSpeech.QUEUE_FLUSH, null, id) == TextToSpeech.ERROR) {
                    finished(id, "error"); return;
                }
                speechTimeout = () -> { if (id.equals(utteranceId)) stopCurrent(); };
                main.postDelayed(speechTimeout, 25000);
            } catch (RuntimeException e) { finished(id, "error"); }
        });
    }

    private void finished(String id, String state) {
        if (utterance == null || !id.equals(utteranceId)) return;
        if (speechTimeout != null) main.removeCallbacks(speechTimeout);
        PluginCall c = utterance;
        utterance = null; utteranceId = null;
        answer(c, state);
    }

    private void stopCurrent() {
        if (utterance != null) finished(utteranceId, "stopped");
        if (tts != null) try { tts.stop(); } catch (RuntimeException ignored) {}
    }

    @PluginMethod public void stop(PluginCall c) {
        main.post(() -> { stopCurrent(); answer(c, "stopped"); });
    }

    @PluginMethod public void settings(PluginCall call) {
        main.post(() -> {
            stopCurrent();
            // Invalidate the current selection so newly downloaded voices are checked next time.
            ++generation; initializing = false; ready = false; availableVoices.clear(); selected = ""; locale = "";
            if (initTimeout != null) main.removeCallbacks(initTimeout);
            if (tts != null) { try { tts.shutdown(); } catch(RuntimeException ignored) {} tts=null; }
            for (PluginCall c : waiters) answer(c,"unavailable");
            waiters.clear();
            String opened = "unavailable";
            try {
                Intent i = new Intent("com.android.settings.TTS_SETTINGS");
                getActivity().startActivity(i); opened = "settings";
            } catch (RuntimeException e) {
                try {
                    getActivity().startActivity(new Intent(TextToSpeech.Engine.ACTION_INSTALL_TTS_DATA));
                    opened = "settings";
                } catch (RuntimeException ignored) {}
            }
            answer(call,opened);
        });
    }

    @Override protected void handleOnPause() { main.post(this::stopCurrent); }
    @Override protected void handleOnDestroy() {
        main.post(() -> {
            destroyed=true; ++generation; initializing=false; ready=false;
            if (initTimeout!=null) main.removeCallbacks(initTimeout);
            for (PluginCall call:waiters) answer(call,"unavailable");
            waiters.clear();
            stopCurrent();
            if (tts!=null) { try { tts.shutdown(); } catch(RuntimeException ignored){} tts=null; }
        });
    }
}
