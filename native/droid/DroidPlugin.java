package com.gasagent.app;

import android.app.Activity;
import android.content.Intent;
import android.graphics.Color;
import android.net.Uri;
import android.util.Base64;
import android.view.Window;

import androidx.activity.result.ActivityResult;
import androidx.core.view.WindowCompat;
import androidx.core.view.WindowInsetsControllerCompat;

import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.ActivityCallback;
import com.getcapacitor.annotation.CapacitorPlugin;

import java.io.OutputStream;

/**
 * إضافة أصلية صغيرة للتطبيق. من JS: Capacitor.Plugins.Droid
 * setBars({ status: '#065f46', nav: '#ffffff', lightNav: true })
 *   تلوين شريط الحالة وشريط التنقل حسب الثيم (فاتح/داكن).
 * saveFile({ name: 'gas-backup.json.gz', mime: 'application/gzip', data: '<base64>' }) ← { uri, bytes }
 *   نافذة «حفظ باسم» الأصلية (ACTION_CREATE_DOCUMENT): المستخدم يختار التنزيلات أو Google Drive أو بطاقة الذاكرة.
 */
@CapacitorPlugin(name = "Droid")
public class DroidPlugin extends Plugin {

    @PluginMethod
    public void setBars(final PluginCall call) {
        final String status = call.getString("status", "#065f46");
        final String nav = call.getString("nav", "#ffffff");
        final boolean lightNav = Boolean.TRUE.equals(call.getBoolean("lightNav", true));
        getActivity().runOnUiThread(() -> {
            try {
                Window w = getActivity().getWindow();
                w.setStatusBarColor(Color.parseColor(status));
                w.setNavigationBarColor(Color.parseColor(nav));
                WindowInsetsControllerCompat c = WindowCompat.getInsetsController(w, w.getDecorView());
                c.setAppearanceLightStatusBars(false);
                c.setAppearanceLightNavigationBars(lightNav);
                call.resolve();
            } catch (Exception e) {
                call.reject("setBars: " + e.getMessage());
            }
        });
    }

    @PluginMethod
    public void saveFile(PluginCall call) {
        String name = call.getString("name", "gas-backup.json");
        String mime = call.getString("mime", "application/octet-stream");
        if (call.getString("data") == null) {
            call.reject("no data");
            return;
        }
        Intent intent = new Intent(Intent.ACTION_CREATE_DOCUMENT);
        intent.addCategory(Intent.CATEGORY_OPENABLE);
        intent.setType(mime);
        intent.putExtra(Intent.EXTRA_TITLE, name);
        startActivityForResult(call, intent, "saveFileResult");
    }

    @ActivityCallback
    private void saveFileResult(PluginCall call, ActivityResult result) {
        if (call == null) return;
        Intent data = result.getData();
        if (result.getResultCode() != Activity.RESULT_OK || data == null || data.getData() == null) {
            call.reject("cancelled", "CANCELLED");
            return;
        }
        Uri uri = data.getData();
        try {
            byte[] bytes = Base64.decode(call.getString("data", ""), Base64.DEFAULT);
            OutputStream os;
            try {
                os = getContext().getContentResolver().openOutputStream(uri, "wt");
            } catch (Exception e) {
                os = getContext().getContentResolver().openOutputStream(uri);
            }
            if (os == null) throw new Exception("openOutputStream returned null");
            try {
                os.write(bytes);
                os.flush();
            } finally {
                os.close();
            }
            JSObject ret = new JSObject();
            ret.put("uri", uri.toString());
            ret.put("bytes", bytes.length);
            call.resolve(ret);
        } catch (Exception e) {
            call.reject("saveFile: " + e.getMessage());
        }
    }
}
