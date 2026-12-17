// One context per plugin, owned by its single inference worker. PCM never leaves the device.
#include <jni.h>
#include <android/asset_manager_jni.h>
#include <android/asset_manager.h>
#include <algorithm>
#include <atomic>
#include <memory>
#include <string>
#include <vector>
#include "whisper.h"

namespace {
struct Engine {
    whisper_context *ctx = nullptr;
    std::atomic<bool> cancelled{false};
    ~Engine() { if (ctx) whisper_free(ctx); }
};

size_t readModel(void *asset, void *out, size_t count) {
    auto *a = static_cast<AAsset *>(asset);
    size_t copied = 0;
    while (copied < count) {
        const int n = AAsset_read(a, static_cast<char *>(out) + copied, count - copied);
        if (n <= 0) break;
        copied += n;
    }
    return copied;
}
bool eofModel(void *asset) { return AAsset_getRemainingLength(static_cast<AAsset *>(asset)) == 0; }
bool aborted(void *engine) { return static_cast<Engine *>(engine)->cancelled.load(); }
}

extern "C" JNIEXPORT jlong JNICALL
Java_com_gasagent_app_VoicePlugin_loadModel(JNIEnv *env, jclass, jobject manager) {
    try {
        AAssetManager *am = AAssetManager_fromJava(env, manager);
        if (!am) return 0;
        std::unique_ptr<AAsset, decltype(&AAsset_close)> asset(
            AAssetManager_open(am, "voice/arabic.bin", AASSET_MODE_STREAMING), AAsset_close);
        if (!asset) return 0;
        whisper_model_loader loader{asset.get(), readModel, eofModel, [](void *) {}};
        auto engine = std::make_unique<Engine>();
        auto params = whisper_context_default_params();
        params.use_gpu = false;
        engine->ctx = whisper_init_with_params(&loader, params);
        if (!engine->ctx || !whisper_is_multilingual(engine->ctx)) return 0;
        return reinterpret_cast<jlong>(engine.release());
    } catch (...) { return 0; }
}

extern "C" JNIEXPORT void JNICALL
Java_com_gasagent_app_VoicePlugin_disposeModel(JNIEnv *, jclass, jlong ptr) {
    delete reinterpret_cast<Engine *>(ptr);
}

extern "C" JNIEXPORT void JNICALL
Java_com_gasagent_app_VoicePlugin_setCancelled(JNIEnv *, jclass, jlong ptr, jboolean value) {
    reinterpret_cast<Engine *>(ptr)->cancelled.store(value);
}

extern "C" JNIEXPORT jbyteArray JNICALL
Java_com_gasagent_app_VoicePlugin_decode(JNIEnv *env, jclass, jlong ptr,
                                        jshortArray pcm, jint n, jint threads, jstring hints) {
    auto *engine = reinterpret_cast<Engine *>(ptr);
    if (!engine || n < 1 || n > env->GetArrayLength(pcm)) return nullptr;
    try {
        std::vector<jshort> data(n);
        env->GetShortArrayRegion(pcm, 0, n, data.data());
        std::vector<float> samples(n);
        for (int i = 0; i < n; ++i) samples[i] = data[i] / 32768.0f;
        const char *names = env->GetStringUTFChars(hints, nullptr);
        if (!names) return nullptr;
        std::string prompt = "لهجة عراقية، قناني غاز، قنينة، قنينتين، قشر، رجّع، استلم، سجّل، تسديد، دين، دينار عراقي. ";
        prompt += names;
        env->ReleaseStringUTFChars(hints, names);

        auto p = whisper_full_default_params(WHISPER_SAMPLING_GREEDY);
        p.n_threads = std::clamp<int>(threads, 1, 4);
        p.language = "ar";
        p.translate = false;
        p.no_context = true;
        p.initial_prompt = prompt.c_str();
        p.no_timestamps = true;
        p.single_segment = true;
        p.greedy.best_of = 1;
        p.temperature = p.temperature_inc = 0;
        p.suppress_nst = true;
        p.print_progress = p.print_realtime = p.print_timestamps = p.print_special = false;
        // One encoder frame per 20 ms. Leave padding without encoding 30s for every short order.
        p.audio_ctx = std::clamp<int>(((n / 320 + 128 + 31) / 32) * 32, 448, 1500);
        p.abort_callback = aborted;
        p.abort_callback_user_data = engine;
        if (aborted(engine) || whisper_full(engine->ctx, p, samples.data(), n) != 0) return nullptr;
        std::string text;
        for (int i = 0; i < whisper_full_n_segments(engine->ctx); ++i) {
            if (whisper_full_get_segment_no_speech_prob(engine->ctx, i) < 0.82f)
                text += whisper_full_get_segment_text(engine->ctx, i);
        }
        jbyteArray bytes = env->NewByteArray(static_cast<jsize>(text.size()));
        if (bytes && !text.empty()) env->SetByteArrayRegion(bytes, 0, text.size(),
            reinterpret_cast<const jbyte *>(text.data()));
        return bytes;
    } catch (...) { return nullptr; }
}
