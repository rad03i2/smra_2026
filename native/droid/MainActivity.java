package com.gasagent.app;

import android.os.Bundle;
import android.view.View;

import com.getcapacitor.BridgeActivity;

/**
 * النشاط الرئيسي. ينسخه scripts/patch-android.sh فوق قالب Capacitor.
 * - يسجّل الإضافات الأصلية: Droid (أشرطة النظام، المشاركة، المجلد، التحديث، القفل)، Voice، Printer، Contacts.
 * - يمنع تمطّط الصفحة كلها عند السحب (أندرويد 12+) — درس من تطبيق المولدة.
 */
public class MainActivity extends BridgeActivity {
    @Override
    public void onCreate(Bundle savedInstanceState) {
        registerPlugin(DroidPlugin.class);
        registerPlugin(VoicePlugin.class);
        registerPlugin(PrinterPlugin.class);
        registerPlugin(ContactsPlugin.class);
        super.onCreate(savedInstanceState);
        try {
            View wv = getBridge().getWebView();
            wv.setOverScrollMode(View.OVER_SCROLL_NEVER);
        } catch (Exception ignored) {
        }
    }
}
