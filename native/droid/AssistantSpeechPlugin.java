package com.gasagent.app;

import android.content.Intent;
import android.os.Handler;
import android.os.Looper;
import android.speech.tts.TextToSpeech;
import android.speech.tts.UtteranceProgressListener;
import android.speech.tts.Voice;
import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;
import java.util.Locale;
import java.util.Set;
import java.util.ArrayList;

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
    private String utteranceId, locale = "";
    private int sequence;
    private Runnable speechTimeout;
    private Runnable initTimeout;

    private void answer(PluginCall call, String state) {
        JSObject r = new JSObject();
        r.put("state", state);
        r.put("locale", locale);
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
            tts = new TextToSpeech(getContext().getApplicationContext(), status ->
                main.post(() -> initialized(gen, status)));
            initTimeout = () -> initialized(gen, TextToSpeech.ERROR);
            main.postDelayed(initTimeout, 5000);
        } catch (RuntimeException e) {
            initialized(gen, TextToSpeech.ERROR);
        }
    }

    private int score(Voice v) {
        // Country is a preference, not a guarantee that the device uses Iraqi dialect.
        int score = v.getQuality() - v.getLatency() / 2;
        if ("IQ".equalsIgnoreCase(v.getLocale().getCountry())) score += 1000;
        return score;
    }

    private void initialized(int gen, int status) {
        if (destroyed || gen != generation || !initializing) return;
        initializing = false;
        if (initTimeout != null) main.removeCallbacks(initTimeout);
        boolean ok = false;
        if (status == TextToSpeech.SUCCESS && tts != null) {
            try {
                Set<Voice> voices = tts.getVoices();
                Voice best = null;
                if (voices != null) for (Voice v : voices) {
                    if (v == null || v.getLocale() == null || !"ar".equals(v.getLocale().getLanguage())
                            || v.isNetworkConnectionRequired()
                            || (v.getFeatures() != null && v.getFeatures().contains(TextToSpeech.Engine.KEY_FEATURE_NOT_INSTALLED))) continue;
                    if (best == null || score(v) > score(best)) best = v;
                }
                if (best != null && tts.setVoice(best) == TextToSpeech.SUCCESS) {
                    locale = best.getLocale().toLanguageTag();
                    tts.setSpeechRate(1.03f);
                    tts.setPitch(1.0f);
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
            tts = null; locale = "";
        }
        ArrayList<PluginCall> calls = new ArrayList<>(waiters);
        waiters.clear();
        for (PluginCall c : calls) answer(c, ok ? "ready" : "no_arabic_voice");
    }

    @PluginMethod public void prepare(PluginCall call) { main.post(() -> ensure(call)); }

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
            ++generation; initializing = false; ready = false;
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
