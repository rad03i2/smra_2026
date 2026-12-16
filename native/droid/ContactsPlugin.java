package com.gasagent.app;

import android.Manifest;
import android.app.Activity;
import android.content.ContentProviderOperation;
import android.content.ContentResolver;
import android.content.Intent;
import android.database.Cursor;
import android.net.Uri;
import android.provider.ContactsContract;

import androidx.activity.result.ActivityResult;

import com.getcapacitor.JSArray;
import com.getcapacitor.JSObject;
import com.getcapacitor.PermissionState;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.ActivityCallback;
import com.getcapacitor.annotation.CapacitorPlugin;
import com.getcapacitor.annotation.Permission;
import com.getcapacitor.annotation.PermissionCallback;

import org.json.JSONObject;

import java.util.ArrayList;

/**
 * جهات الاتصال (القسم 18.2). من JS: Capacitor.Plugins.Contacts
 * pick() ← { name, phone } نافذة اختيار رقم من جهات الهاتف (لا تحتاج إذنًا: النظام يمنح الرقم المختار فقط).
 * export({ list: [{ name, phone }] }) ← { added, skipped, failed } يضيف الأرقام غير الموجودة (WRITE_CONTACTS، دفعات applyBatch).
 *   كي يفتح واتساب محادثة الزبون مع صورة الوصل.
 */
@CapacitorPlugin(name = "Contacts", permissions = {
    @Permission(alias = "contacts", strings = { Manifest.permission.READ_CONTACTS, Manifest.permission.WRITE_CONTACTS })
})
public class ContactsPlugin extends Plugin {

    @PluginMethod
    public void pick(PluginCall call) {
        Intent i = new Intent(Intent.ACTION_PICK, ContactsContract.CommonDataKinds.Phone.CONTENT_URI);
        startActivityForResult(call, i, "pickResult");
    }

    @ActivityCallback
    private void pickResult(PluginCall call, ActivityResult result) {
        if (call == null) return;
        Intent data = result.getData();
        if (result.getResultCode() != Activity.RESULT_OK || data == null || data.getData() == null) {
            call.reject("cancelled", "CANCELLED");
            return;
        }
        Cursor c = null;
        try {
            c = getContext().getContentResolver().query(data.getData(), new String[] {
                ContactsContract.CommonDataKinds.Phone.DISPLAY_NAME,
                ContactsContract.CommonDataKinds.Phone.NUMBER
            }, null, null, null);
            if (c == null || !c.moveToFirst()) {
                call.reject("لم يُقرأ الرقم");
                return;
            }
            JSObject r = new JSObject();
            r.put("name", c.getString(0) != null ? c.getString(0) : "");
            r.put("phone", c.getString(1) != null ? c.getString(1) : "");
            call.resolve(r);
        } catch (Exception e) {
            call.reject("pick: " + e.getMessage());
        } finally {
            if (c != null) c.close();
        }
    }

    @PluginMethod
    public void export(PluginCall call) {
        if (getPermissionState("contacts") != PermissionState.GRANTED) {
            requestPermissionForAlias("contacts", call, "contactsPerm");
            return;
        }
        doExport(call);
    }

    @PermissionCallback
    private void contactsPerm(PluginCall call) {
        if (getPermissionState("contacts") == PermissionState.GRANTED) doExport(call);
        else call.reject("لم يُسمح بالوصول إلى جهات الاتصال", "DENIED");
    }

    private boolean exists(ContentResolver cr, String phone) {
        Cursor c = null;
        try {
            Uri u = Uri.withAppendedPath(ContactsContract.PhoneLookup.CONTENT_FILTER_URI, Uri.encode(phone));
            c = cr.query(u, new String[] { ContactsContract.PhoneLookup._ID }, null, null, null);
            return c != null && c.getCount() > 0;
        } catch (Exception e) {
            return false;
        } finally {
            if (c != null) c.close();
        }
    }

    private void doExport(final PluginCall call) {
        final JSArray list = call.getArray("list");
        if (list == null) {
            call.reject("no list");
            return;
        }
        new Thread(() -> {
            ContentResolver cr = getContext().getContentResolver();
            int added = 0, skipped = 0, failed = 0;
            ArrayList<ContentProviderOperation> ops = new ArrayList<>();
            int pending = 0;
            for (int i = 0; i < list.length(); i++) {
                try {
                    JSONObject o = list.getJSONObject(i);
                    String name = o.optString("name", "").trim();
                    String phone = o.optString("phone", "").trim();
                    if (name.length() == 0 || phone.length() == 0 || exists(cr, phone)) {
                        skipped++;
                        continue;
                    }
                    int back = ops.size();
                    ops.add(ContentProviderOperation.newInsert(ContactsContract.RawContacts.CONTENT_URI)
                        .withValue(ContactsContract.RawContacts.ACCOUNT_TYPE, null)
                        .withValue(ContactsContract.RawContacts.ACCOUNT_NAME, null)
                        .build());
                    ops.add(ContentProviderOperation.newInsert(ContactsContract.Data.CONTENT_URI)
                        .withValueBackReference(ContactsContract.Data.RAW_CONTACT_ID, back)
                        .withValue(ContactsContract.Data.MIMETYPE, ContactsContract.CommonDataKinds.StructuredName.CONTENT_ITEM_TYPE)
                        .withValue(ContactsContract.CommonDataKinds.StructuredName.DISPLAY_NAME, name)
                        .build());
                    ops.add(ContentProviderOperation.newInsert(ContactsContract.Data.CONTENT_URI)
                        .withValueBackReference(ContactsContract.Data.RAW_CONTACT_ID, back)
                        .withValue(ContactsContract.Data.MIMETYPE, ContactsContract.CommonDataKinds.Phone.CONTENT_ITEM_TYPE)
                        .withValue(ContactsContract.CommonDataKinds.Phone.NUMBER, phone)
                        .withValue(ContactsContract.CommonDataKinds.Phone.TYPE, ContactsContract.CommonDataKinds.Phone.TYPE_MOBILE)
                        .build());
                    pending++;
                    if (pending >= 50) {
                        try {
                            cr.applyBatch(ContactsContract.AUTHORITY, ops);
                            added += pending;
                        } catch (Exception e) {
                            failed += pending;
                        }
                        ops.clear();
                        pending = 0;
                        JSObject p = new JSObject();
                        p.put("done", i + 1);
                        p.put("total", list.length());
                        notifyListeners("progress", p);
                    }
                } catch (Exception e) {
                    failed++;
                }
            }
            if (pending > 0) {
                try {
                    cr.applyBatch(ContactsContract.AUTHORITY, ops);
                    added += pending;
                } catch (Exception e) {
                    failed += pending;
                }
            }
            JSObject r = new JSObject();
            r.put("added", added);
            r.put("skipped", skipped);
            r.put("failed", failed);
            call.resolve(r);
        }).start();
    }
}
