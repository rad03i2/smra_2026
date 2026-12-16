package com.gasagent.app;

import android.bluetooth.BluetoothAdapter;
import android.bluetooth.BluetoothClass;
import android.bluetooth.BluetoothDevice;
import android.bluetooth.BluetoothManager;
import android.bluetooth.BluetoothSocket;
import android.content.Context;
import android.content.Intent;
import android.os.Build;
import android.provider.Settings;
import android.util.Base64;

import com.getcapacitor.JSArray;
import com.getcapacitor.JSObject;
import com.getcapacitor.PermissionState;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;
import com.getcapacitor.annotation.Permission;
import com.getcapacitor.annotation.PermissionCallback;

import java.io.OutputStream;
import java.lang.reflect.Method;
import java.util.Set;
import java.util.UUID;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;

/**
 * الطباعة على الطابعات الحرارية بالبلوتوث SPP (القسم 18.1). من JS: Capacitor.Plugins.Printer
 * list() ← { enabled, devices: [{ name, address, printer }] } الأجهزة المقترنة.
 * print({ address, data: '<base64 ESC/POS>' }) ← { bytes } — البايتات تُبنى في JS (escpos.js: صورة raster «GS v 0»).
 *   طابور تسلسلي (خيط واحد) ومحاولة ثانية تلقائية عند فشل الاتصال.
 * settings() يفتح إعدادات البلوتوث للاقتران.
 */
@CapacitorPlugin(name = "Printer", permissions = {
    @Permission(alias = "bt", strings = { "android.permission.BLUETOOTH_CONNECT" })
})
public class PrinterPlugin extends Plugin {
    private static final UUID SPP = UUID.fromString("00001101-0000-1000-8000-00805F9B34FB");
    private final ExecutorService queue = Executors.newSingleThreadExecutor();

    private boolean needPerm() {
        return Build.VERSION.SDK_INT >= 31 && getPermissionState("bt") != PermissionState.GRANTED;
    }

    private BluetoothAdapter adapter() {
        BluetoothManager m = (BluetoothManager) getContext().getSystemService(Context.BLUETOOTH_SERVICE);
        return m != null ? m.getAdapter() : null;
    }

    @PluginMethod
    public void list(PluginCall call) {
        if (needPerm()) {
            requestPermissionForAlias("bt", call, "btPerm");
            return;
        }
        doList(call);
    }

    @PluginMethod
    public void print(PluginCall call) {
        if (needPerm()) {
            requestPermissionForAlias("bt", call, "btPerm");
            return;
        }
        doPrint(call);
    }

    @PermissionCallback
    private void btPerm(PluginCall call) {
        if (getPermissionState("bt") != PermissionState.GRANTED) {
            call.reject("لم يُسمح بالوصول إلى البلوتوث", "DENIED");
            return;
        }
        if ("print".equals(call.getMethodName())) doPrint(call);
        else doList(call);
    }

    private void doList(PluginCall call) {
        BluetoothAdapter a = adapter();
        if (a == null) {
            call.reject("الهاتف بلا بلوتوث", "NO_BT");
            return;
        }
        JSObject r = new JSObject();
        JSArray list = new JSArray();
        try {
            r.put("enabled", a.isEnabled());
            if (a.isEnabled()) {
                Set<BluetoothDevice> bonded = a.getBondedDevices();
                if (bonded != null) {
                    for (BluetoothDevice d : bonded) {
                        JSObject o = new JSObject();
                        o.put("name", d.getName() != null ? d.getName() : d.getAddress());
                        o.put("address", d.getAddress());
                        BluetoothClass c = d.getBluetoothClass();
                        o.put("printer", c != null && c.getMajorDeviceClass() == BluetoothClass.Device.Major.IMAGING);
                        list.put(o);
                    }
                }
            }
        } catch (SecurityException e) {
            call.reject("لم يُسمح بالوصول إلى البلوتوث", "DENIED");
            return;
        }
        r.put("devices", list);
        call.resolve(r);
    }

    private void doPrint(final PluginCall call) {
        final String address = call.getString("address");
        final String data = call.getString("data");
        if (address == null || data == null) {
            call.reject("لا طابعة أو لا بيانات");
            return;
        }
        final BluetoothAdapter a = adapter();
        if (a == null || !a.isEnabled()) {
            call.reject("شغّل البلوتوث أولًا", "BT_OFF");
            return;
        }
        final byte[] bytes = Base64.decode(data, Base64.DEFAULT);
        queue.execute(() -> {
            Exception last = null;
            for (int attempt = 0; attempt < 2; attempt++) {
                try {
                    send(a, address, bytes);
                    JSObject r = new JSObject();
                    r.put("bytes", bytes.length);
                    r.put("attempts", attempt + 1);
                    call.resolve(r);
                    return;
                } catch (Exception e) {
                    last = e;
                    try { Thread.sleep(700); } catch (InterruptedException ignored) { }
                }
            }
            call.reject("تعذّر الاتصال بالطابعة — تأكد أنها مشغّلة وقريبة (" + (last != null ? last.getMessage() : "") + ")", "PRINT_FAIL");
        });
    }

    private BluetoothSocket open(BluetoothDevice d, int how) throws Exception {
        if (how == 0) return d.createRfcommSocketToServiceRecord(SPP);
        if (how == 1) return d.createInsecureRfcommSocketToServiceRecord(SPP);
        Method m = d.getClass().getMethod("createRfcommSocket", int.class);
        return (BluetoothSocket) m.invoke(d, 1);
    }

    private void send(BluetoothAdapter a, String address, byte[] bytes) throws Exception {
        BluetoothDevice d = a.getRemoteDevice(address);
        try { a.cancelDiscovery(); } catch (SecurityException ignored) { }
        BluetoothSocket s = null;
        Exception err = null;
        for (int how = 0; how < 3 && s == null; how++) {
            BluetoothSocket t = null;
            try {
                t = open(d, how);
                t.connect();
                s = t;
            } catch (Exception e) {
                err = e;
                if (t != null) try { t.close(); } catch (Exception ignored) { }
            }
        }
        if (s == null) throw err != null ? err : new Exception("connect");
        try {
            OutputStream os = s.getOutputStream();
            // دفعات صغيرة: ذاكرة الطابعات الرخيصة صغيرة
            int chunk = 512;
            for (int i = 0; i < bytes.length; i += chunk) {
                os.write(bytes, i, Math.min(chunk, bytes.length - i));
                os.flush();
                Thread.sleep(12);
            }
            // مهلة حتى تُفرغ الطابعة ذاكرتها قبل إغلاق الاتصال
            Thread.sleep(Math.min(4000, 400 + bytes.length / 20));
        } finally {
            try { s.close(); } catch (Exception ignored) { }
        }
    }

    @PluginMethod
    public void settings(PluginCall call) {
        try {
            Intent i = new Intent(Settings.ACTION_BLUETOOTH_SETTINGS);
            i.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
            getContext().startActivity(i);
            call.resolve();
        } catch (Exception e) {
            call.reject("settings: " + e.getMessage());
        }
    }
}
