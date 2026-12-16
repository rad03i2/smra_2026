package com.gasagent.app;

import android.app.Activity;
import android.content.ComponentName;
import android.content.Context;
import android.content.Intent;
import android.os.Build;
import android.os.PowerManager;
import android.provider.Settings;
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
 * info() ← { manufacturer, model, sdk, ignoringBattery }
 * openSettings({ kind: 'battery'|'autostart'|'notif'|'app' })
 *   شاشات النظام لاستثناء البطارية والتشغيل التلقائي (هواتف شاومي/أوبو/فيفو/هواوي/تكنو) كي تصل الإشعارات والتطبيق مغلق.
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

    @PluginMethod
    public void info(PluginCall call) {
        JSObject ret = new JSObject();
        ret.put("manufacturer", Build.MANUFACTURER);
        ret.put("model", Build.MODEL);
        ret.put("sdk", Build.VERSION.SDK_INT);
        boolean ign = false;
        try {
            PowerManager pm = (PowerManager) getContext().getSystemService(Context.POWER_SERVICE);
            if (pm != null && Build.VERSION.SDK_INT >= 23) ign = pm.isIgnoringBatteryOptimizations(getContext().getPackageName());
        } catch (Exception e) {
            ign = false;
        }
        ret.put("ignoringBattery", ign);
        call.resolve(ret);
    }

    // شاشات التشغيل التلقائي المعروفة لكل شركة (تُجرّب بالترتيب، وإلا صفحة التطبيق)
    private static final String[][] AUTOSTART = {
        {"com.miui.securitycenter", "com.miui.permcenter.autostart.AutoStartManagementActivity"},
        {"com.coloros.safecenter", "com.coloros.safecenter.permission.startup.StartupAppListActivity"},
        {"com.coloros.safecenter", "com.coloros.safecenter.startupapp.StartupAppListActivity"},
        {"com.oplus.safecenter", "com.oplus.safecenter.permission.startup.StartupAppListActivity"},
        {"com.oppo.safe", "com.oppo.safe.permission.startup.StartupAppListActivity"},
        {"com.vivo.permissionmanager", "com.vivo.permissionmanager.activity.BgStartUpManagerActivity"},
        {"com.iqoo.secure", "com.iqoo.secure.ui.phoneoptimize.AddWhiteListActivity"},
        {"com.huawei.systemmanager", "com.huawei.systemmanager.startupmgr.ui.StartupNormalAppListActivity"},
        {"com.huawei.systemmanager", "com.huawei.systemmanager.optimize.process.ProtectActivity"},
        {"com.hihonor.systemmanager", "com.hihonor.systemmanager.startupmgr.ui.StartupNormalAppListActivity"},
        {"com.transsion.phonemaster", "com.cyin.himgr.autostart.AutoStartActivity"},
        {"com.letv.android.letvsafe", "com.letv.android.letvsafe.AutobootManageActivity"},
        {"com.asus.mobilemanager", "com.asus.mobilemanager.MainActivity"},
        {"com.samsung.android.lool", "com.samsung.android.sm.ui.battery.BatteryActivity"},
    };

    private boolean tryStart(Intent i) {
        try {
            i.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
            if (i.resolveActivity(getContext().getPackageManager()) == null) return false;
            getContext().startActivity(i);
            return true;
        } catch (Exception e) {
            return false;
        }
    }

    @PluginMethod
    public void openSettings(PluginCall call) {
        String kind = call.getString("kind", "app");
        String pkg = getContext().getPackageName();
        boolean ok = false;
        if ("battery".equals(kind) && Build.VERSION.SDK_INT >= 23) {
            Intent i = new Intent(Settings.ACTION_REQUEST_IGNORE_BATTERY_OPTIMIZATIONS, Uri.parse("package:" + pkg));
            ok = tryStart(i);
            if (!ok) ok = tryStart(new Intent(Settings.ACTION_IGNORE_BATTERY_OPTIMIZATION_SETTINGS));
        } else if ("autostart".equals(kind)) {
            for (String[] c : AUTOSTART) {
                Intent i = new Intent();
                i.setComponent(new ComponentName(c[0], c[1]));
                if (tryStart(i)) { ok = true; break; }
            }
        } else if ("notif".equals(kind) && Build.VERSION.SDK_INT >= 26) {
            Intent i = new Intent(Settings.ACTION_APP_NOTIFICATION_SETTINGS);
            i.putExtra(Settings.EXTRA_APP_PACKAGE, pkg);
            ok = tryStart(i);
        }
        if (!ok) ok = tryStart(new Intent(Settings.ACTION_APPLICATION_DETAILS_SETTINGS, Uri.parse("package:" + pkg)));
        JSObject ret = new JSObject();
        ret.put("opened", ok);
        call.resolve(ret);
    }
}
