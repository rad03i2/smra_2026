package com.gasagent.app;

import android.os.Bundle;
import android.view.View;
import java.io.File;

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
        registerPlugin(GasWidgetsPlugin.class);
        registerPlugin(VoicePlugin.class);
        registerPlugin(AssistantSpeechPlugin.class);
        registerPlugin(PrinterPlugin.class);
        registerPlugin(ContactsPlugin.class);
        super.onCreate(savedInstanceState);
        // ملفات التثبيت المؤقتة للإصدارين الكبيرين فقط. لا نلمس ملفات المستخدم أو النسخ الاحتياطية.
        new Thread(() -> {
            try {
                File updates = new File(getApplicationContext().getCacheDir(), "update");
                for (String name : new String[]{"gas-agent-12.apk", "gas-agent-13.apk"}) {
                    File installer = new File(updates, name);
                    if (installer.isFile()) installer.delete();
                }
            } catch (SecurityException ignored) { }
        }, "old-installers").start();
        try {
            View wv = getBridge().getWebView();
            wv.setOverScrollMode(View.OVER_SCROLL_NEVER);
        } catch (Exception ignored) {
        }
    }
}
