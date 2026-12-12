package com.gasagent.app;

import android.os.Bundle;
import android.view.View;

import com.getcapacitor.BridgeActivity;

/**
 * النشاط الرئيسي. ينسخه scripts/patch-android.sh فوق قالب Capacitor.
 * - يسجّل الإضافة الأصلية DroidPlugin (أشرطة النظام).
 * - يمنع تمطّط الصفحة كلها عند السحب (أندرويد 12+) — درس من تطبيق المولدة.
 */
public class MainActivity extends BridgeActivity {
    @Override
    public void onCreate(Bundle savedInstanceState) {
        registerPlugin(DroidPlugin.class);
        super.onCreate(savedInstanceState);
        try {
            View wv = getBridge().getWebView();
            wv.setOverScrollMode(View.OVER_SCROLL_NEVER);
        } catch (Exception ignored) {
        }
    }
}
