package com.gasagent.app;

import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;

@CapacitorPlugin(name="GasWidgets")
public class GasWidgetsPlugin extends Plugin {
    private static final ExecutorService queue = Executors.newSingleThreadExecutor();
    @PluginMethod public void publish(PluginCall call) {
        String data = call.getString("summary","");
        queue.execute(() -> {
            try { GasWidget.publish(getContext().getApplicationContext(),data); call.resolve(); }
            catch (RuntimeException err) { call.reject("تعذر تحديث الويدجت"); }
        });
    }
    @PluginMethod public void takeAction(PluginCall call) {
        JSObject r=new JSObject();
        r.put("target",GasWidget.takeAction());
        call.resolve(r);
    }
}
