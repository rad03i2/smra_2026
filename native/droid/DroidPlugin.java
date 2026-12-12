package com.gasagent.app;

import android.graphics.Color;
import android.view.Window;

import androidx.core.view.WindowCompat;
import androidx.core.view.WindowInsetsControllerCompat;

import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;

/**
 * إضافة أصلية صغيرة للتطبيق. من JS: Capacitor.Plugins.Droid
 * setBars({ status: '#065f46', nav: '#ffffff', lightNav: true })
 *   تلوين شريط الحالة وشريط التنقل حسب الثيم (فاتح/داكن).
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
}
