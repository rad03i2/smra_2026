package com.gasagent.app;

import android.app.Activity;
import android.app.PendingIntent;
import android.appwidget.AppWidgetManager;
import android.appwidget.AppWidgetProvider;
import android.appwidget.AppWidgetProviderInfo;
import android.content.ComponentName;
import android.content.Context;
import android.content.Intent;
import android.content.SharedPreferences;
import android.os.Bundle;
import android.os.SystemClock;
import android.widget.RemoteViews;
import java.text.SimpleDateFormat;
import java.util.Date;
import java.util.Locale;
import org.json.JSONObject;

/** Home summaries and a separate, data-free shortcut widget. */
public abstract class GasWidget extends AppWidgetProvider {
    public static final class Stock extends GasWidget {}
    public static final class Day extends GasWidget {}
    public static final class Ledger extends GasWidget {}
    public static final class Quick extends GasWidget {}
    private static final Class<?>[] SUMMARY = { Stock.class, Day.class, Ledger.class };
    private static String action = "";
    private static long opened;
    // The launcher only receives immutable intents targeting this private entry point.
    public static final class Open extends Activity {
        @Override public void onCreate(Bundle state) {
            super.onCreate(state);
            if (state == null) {
                synchronized (GasWidget.class) {
                    action = getIntent().getStringExtra("target");
                    opened = SystemClock.elapsedRealtime();
                }
                startActivity(new Intent(this, MainActivity.class)
                    .addFlags(Intent.FLAG_ACTIVITY_CLEAR_TOP | Intent.FLAG_ACTIVITY_SINGLE_TOP));
            }
            finish();
        }
    }
    static synchronized String takeAction() {
        String next = action;
        action = "";
        return next != null && SystemClock.elapsedRealtime()-opened < 60000 ? next : "";
    }
    private static PendingIntent target(Context c, String key) {
        Intent i = new Intent(c, Open.class).setAction(c.getPackageName()+".widget."+key).putExtra("target",key);
        return PendingIntent.getActivity(c,0,i,PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE);
    }
    private static SharedPreferences prefs(Context c) {
        return c.getSharedPreferences("gas_widget",Context.MODE_PRIVATE);
    }
    static synchronized void publish(Context c, String data) {
        SharedPreferences p = prefs(c);
        if (data.equals(p.getString("summary", ""))) return;
        if (data.isEmpty()) p.edit().clear().apply();
        else p.edit().putString("summary",data).apply();
        AppWidgetManager m = AppWidgetManager.getInstance(c);
        for (Class<?> type : SUMMARY) {
            int[] ids = m.getAppWidgetIds(new ComponentName(c,type));
            for (int id : ids) paint(c,m,id,type);
        }
    }
    private static void paint(Context c, AppWidgetManager m, int id, Class<?> type) {
        Bundle opts = m.getAppWidgetOptions(id);
        boolean quick = type == Quick.class ||
            (opts.getInt(AppWidgetManager.OPTION_APPWIDGET_HOST_CATEGORY,0) & AppWidgetProviderInfo.WIDGET_CATEGORY_KEYGUARD) != 0;
        boolean stock = type == Stock.class, large = type == Ledger.class;
        int layout = quick ? R.layout.gas_widget_quick : stock ? R.layout.gas_widget_stock :
            large ? R.layout.gas_widget_ledger : R.layout.gas_widget_day;
        RemoteViews v = new RemoteViews(c.getPackageName(),layout);
        v.setOnClickPendingIntent(R.id.gw_root,target(c,stock&&!quick?"stock":"home"));
        if (quick || !stock) {
            v.setOnClickPendingIntent(R.id.gw_record,target(c,"record"));
            v.setOnClickPendingIntent(R.id.gw_ask,target(c,"ask"));
        }
        if (!quick) {
            JSONObject data;
            try { data = new JSONObject(prefs(c).getString("summary","")); }
            catch (Exception ignored) { data = new JSONObject(); }
            String day = new SimpleDateFormat("yyyy-MM-dd",Locale.US).format(new Date());
            boolean today = day.equals(data.optString("day"));
            String stamp = data.optString("stamp", "افتح التطبيق");
            v.setTextViewText(R.id.gw_stamp,stamp);
            v.setTextViewText(R.id.gw_full,data.optString("full","—"));
            v.setTextViewText(R.id.gw_empty,data.optString("empty","—"));
            if (!stock) {
                v.setTextViewText(R.id.gw_sold,today ? data.optString("sold","—") : "—");
                v.setOnClickPendingIntent(R.id.gw_sale,target(c,"sale"));
                v.setOnClickPendingIntent(R.id.gw_pay,target(c,"payment"));
                v.setOnClickPendingIntent(R.id.gw_full,target(c,"stock"));
                v.setOnClickPendingIntent(R.id.gw_empty,target(c,"stock"));
                v.setOnClickPendingIntent(R.id.gw_sold,target(c,"reports"));
            }
            if (large) {
                v.setTextViewText(R.id.gw_cash,today ? data.optString("cash","—") : "—");
                v.setTextViewText(R.id.gw_debt,data.optString("debt","—"));
                v.setOnClickPendingIntent(R.id.gw_cash,target(c,"reports"));
                v.setOnClickPendingIntent(R.id.gw_debt,target(c,"customers"));
                int[] rows={R.id.gw_entry0,R.id.gw_entry1,R.id.gw_entry2};
                for(int n=0;n<rows.length;n++){
                    v.setTextViewText(rows[n],data.optString("entry"+n,""));
                    v.setOnClickPendingIntent(rows[n],target(c,"log"));
                }
            }
        }
        m.updateAppWidget(id,v);
    }
    @Override public void onUpdate(Context c,AppWidgetManager m,int[] ids) {
        for(int id:ids) paint(c,m,id,getClass());
    }
    @Override public void onAppWidgetOptionsChanged(Context c,AppWidgetManager m,int id,Bundle opts) {
        paint(c,m,id,getClass());
    }
}
