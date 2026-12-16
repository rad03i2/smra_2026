package com.gasagent.app;

import android.app.Activity;
import android.content.ClipData;
import android.content.ComponentName;
import android.content.ContentResolver;
import android.content.Context;
import android.content.Intent;
import android.content.UriPermission;
import android.content.pm.PackageManager;
import android.database.Cursor;
import android.os.Build;
import android.os.PowerManager;
import android.provider.DocumentsContract;
import android.provider.Settings;
import android.graphics.Color;
import android.net.Uri;
import android.util.Base64;
import android.view.Window;
import android.view.WindowManager;

import androidx.activity.result.ActivityResult;
import androidx.biometric.BiometricManager;
import androidx.biometric.BiometricPrompt;
import androidx.core.content.ContextCompat;
import androidx.core.content.FileProvider;
import androidx.core.view.WindowCompat;
import androidx.core.view.WindowInsetsControllerCompat;
import androidx.fragment.app.FragmentActivity;

import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.ActivityCallback;
import com.getcapacitor.annotation.CapacitorPlugin;

import java.io.File;
import java.io.FileOutputStream;
import java.io.InputStream;
import java.io.OutputStream;
import java.net.HttpURLConnection;
import java.net.URL;
import java.net.URLEncoder;
import java.util.ArrayList;
import java.util.Collections;

/**
 * إضافة أصلية صغيرة للتطبيق. من JS: Capacitor.Plugins.Droid
 * setBars({ status: '#065f46', nav: '#ffffff', lightNav: true })
 *   تلوين شريط الحالة وشريط التنقل حسب الثيم (فاتح/داكن).
 * saveFile({ name: 'gas-backup.json.gz', mime: 'application/gzip', data: '<base64>' }) ← { uri, bytes }
 *   نافذة «حفظ باسم» الأصلية (ACTION_CREATE_DOCUMENT): المستخدم يختار التنزيلات أو Google Drive أو بطاقة الذاكرة.
 * info() ← { manufacturer, model, sdk, ignoringBattery }
 * openSettings({ kind: 'battery'|'autostart'|'notif'|'app' })
 *   شاشات النظام لاستثناء البطارية والتشغيل التلقائي (هواتف شاومي/أوبو/فيفو/هواوي/تكنو) كي تصل الإشعارات والتطبيق مغلق.
 * — المرحلة 3 —
 * share({ name, mime, data, text?, pkg? }) مشاركة ملف (صورة وصل، نسخة احتياطية) عبر FileProvider.
 * whatsapp({ phone: '9647…', text?, name?, mime?, data? }) ← { app } محادثة الزبون مباشرة (مع صورة أو نص فقط).
 * sms({ phone, text }) رسالة نصية جاهزة.
 * pickFolder() ← { uri, name } مجلد خارجي بإذن دائم (ACTION_OPEN_DOCUMENT_TREE).
 * writeFolder({ uri, name, mime, data, prefix?, keep? }) ← { name, bytes } يكتب النسخة ويحذف الأقدم (keep).
 * folderOk({ uri }) ← { ok } هل ما زال الإذن قائمًا.
 * download({ url, name }) ← { path, bytes } تنزيل ملف التحديث إلى cache (حدث «download» {loaded,total}).
 * installApk({ path }) ← { started } أو { needPermission } فتح المثبّت (REQUEST_INSTALL_PACKAGES).
 * authAvailable() ← { available, biometric } · auth({ title, subtitle }) ← { ok, code?, message? } قفل البصمة/رمز الهاتف.
 * privacy({ on }) إخفاء محتوى التطبيق من قائمة التطبيقات الأخيرة.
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

    /* ==================== المرحلة 3 ==================== */

    private File cacheFile(String dir, String name) {
        File d = new File(getContext().getCacheDir(), dir);
        if (!d.exists()) d.mkdirs();
        String safe = name.replaceAll("[\\\\/:*?\"<>|]", "_");
        return new File(d, safe);
    }

    private Uri writeShare(String name, String b64) throws Exception {
        File f = cacheFile("share", name);
        FileOutputStream os = new FileOutputStream(f);
        try {
            os.write(Base64.decode(b64, Base64.DEFAULT));
        } finally {
            os.close();
        }
        return FileProvider.getUriForFile(getContext(), getContext().getPackageName() + ".fileprovider", f);
    }

    private boolean installed(String pkg) {
        try {
            getContext().getPackageManager().getPackageInfo(pkg, 0);
            return true;
        } catch (Exception e) {
            return false;
        }
    }

    @PluginMethod
    public void share(PluginCall call) {
        try {
            String text = call.getString("text");
            String data = call.getString("data");
            String pkg = call.getString("pkg");
            Intent i = new Intent(Intent.ACTION_SEND);
            if (data != null) {
                Uri u = writeShare(call.getString("name", "file.bin"), data);
                i.setType(call.getString("mime", "application/octet-stream"));
                i.putExtra(Intent.EXTRA_STREAM, u);
                i.setClipData(ClipData.newRawUri("", u));
                i.addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION);
            } else {
                i.setType("text/plain");
            }
            if (text != null) i.putExtra(Intent.EXTRA_TEXT, text);
            Intent go = i;
            if (pkg != null && installed(pkg)) i.setPackage(pkg);
            else {
                go = Intent.createChooser(i, call.getString("title", "مشاركة"));
                go.addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION);
            }
            getActivity().startActivity(go);
            call.resolve();
        } catch (Exception e) {
            call.reject("share: " + e.getMessage());
        }
    }

    private static final String[] WA = { "com.whatsapp", "com.whatsapp.w4b" };

    @PluginMethod
    public void whatsapp(PluginCall call) {
        String phone = call.getString("phone", "").replaceAll("[^0-9]", "");
        String text = call.getString("text");
        String data = call.getString("data");
        String app = null;
        for (String p : WA) if (installed(p)) { app = p; break; }
        try {
            if (data != null) {
                if (app == null) {
                    call.reject("واتساب غير مثبّت", "NO_WA");
                    return;
                }
                Uri u = writeShare(call.getString("name", "receipt.png"), data);
                Intent i = new Intent(Intent.ACTION_SEND);
                i.setPackage(app);
                i.setType(call.getString("mime", "image/png"));
                i.putExtra(Intent.EXTRA_STREAM, u);
                i.setClipData(ClipData.newRawUri("", u));
                if (text != null) i.putExtra(Intent.EXTRA_TEXT, text);
                if (phone.length() > 0) i.putExtra("jid", phone + "@s.whatsapp.net");
                i.addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION);
                getActivity().startActivity(i);
            } else {
                String url = "https://api.whatsapp.com/send?phone=" + phone + (text != null ? "&text=" + URLEncoder.encode(text, "UTF-8") : "");
                Intent i = new Intent(Intent.ACTION_VIEW, Uri.parse(url));
                if (app != null) i.setPackage(app);
                getActivity().startActivity(i);
            }
            JSObject r = new JSObject();
            r.put("app", app != null ? app : "browser");
            call.resolve(r);
        } catch (Exception e) {
            call.reject("whatsapp: " + e.getMessage());
        }
    }

    @PluginMethod
    public void sms(PluginCall call) {
        try {
            Intent i = new Intent(Intent.ACTION_SENDTO, Uri.parse("smsto:" + call.getString("phone", "")));
            i.putExtra("sms_body", call.getString("text", ""));
            getActivity().startActivity(i);
            call.resolve();
        } catch (Exception e) {
            call.reject("sms: " + e.getMessage());
        }
    }

    /* ---------- المجلد الخارجي للنسخ التلقائي ---------- */

    @PluginMethod
    public void pickFolder(PluginCall call) {
        Intent i = new Intent(Intent.ACTION_OPEN_DOCUMENT_TREE);
        i.addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION | Intent.FLAG_GRANT_WRITE_URI_PERMISSION
            | Intent.FLAG_GRANT_PERSISTABLE_URI_PERMISSION | Intent.FLAG_GRANT_PREFIX_URI_PERMISSION);
        startActivityForResult(call, i, "pickFolderResult");
    }

    @ActivityCallback
    private void pickFolderResult(PluginCall call, ActivityResult result) {
        if (call == null) return;
        Intent data = result.getData();
        if (result.getResultCode() != Activity.RESULT_OK || data == null || data.getData() == null) {
            call.reject("cancelled", "CANCELLED");
            return;
        }
        Uri tree = data.getData();
        try {
            getContext().getContentResolver().takePersistableUriPermission(tree,
                Intent.FLAG_GRANT_READ_URI_PERMISSION | Intent.FLAG_GRANT_WRITE_URI_PERMISSION);
        } catch (Exception e) {
            call.reject("تعذّر حفظ إذن المجلد: " + e.getMessage());
            return;
        }
        JSObject r = new JSObject();
        r.put("uri", tree.toString());
        r.put("name", folderName(tree));
        call.resolve(r);
    }

    private String folderName(Uri tree) {
        Cursor c = null;
        try {
            Uri doc = DocumentsContract.buildDocumentUriUsingTree(tree, DocumentsContract.getTreeDocumentId(tree));
            c = getContext().getContentResolver().query(doc, new String[] { DocumentsContract.Document.COLUMN_DISPLAY_NAME }, null, null, null);
            if (c != null && c.moveToFirst() && c.getString(0) != null) return c.getString(0);
        } catch (Exception ignored) {
        } finally {
            if (c != null) c.close();
        }
        String id = DocumentsContract.getTreeDocumentId(tree);
        int k = id.lastIndexOf(':');
        return k >= 0 ? id.substring(k + 1) : id;
    }

    private boolean hasGrant(String uri) {
        for (UriPermission p : getContext().getContentResolver().getPersistedUriPermissions()) {
            if (p.getUri().toString().equals(uri) && p.isWritePermission()) return true;
        }
        return false;
    }

    @PluginMethod
    public void folderOk(PluginCall call) {
        JSObject r = new JSObject();
        String u = call.getString("uri");
        r.put("ok", u != null && hasGrant(u));
        call.resolve(r);
    }

    @PluginMethod
    public void writeFolder(final PluginCall call) {
        final String uri = call.getString("uri");
        final String name = call.getString("name");
        final String data = call.getString("data");
        if (uri == null || name == null || data == null) {
            call.reject("missing args");
            return;
        }
        if (!hasGrant(uri)) {
            call.reject("انتهى إذن المجلد — اختره من جديد", "NOPERM");
            return;
        }
        new Thread(() -> {
            try {
                ContentResolver cr = getContext().getContentResolver();
                Uri tree = Uri.parse(uri);
                String parentId = DocumentsContract.getTreeDocumentId(tree);
                Uri parent = DocumentsContract.buildDocumentUriUsingTree(tree, parentId);
                Uri kids = DocumentsContract.buildChildDocumentsUriUsingTree(tree, parentId);
                String prefix = call.getString("prefix", "");
                int keep = call.getInt("keep", 30);
                Uri target = null;
                ArrayList<String[]> mine = new ArrayList<>();
                Cursor c = cr.query(kids, new String[] { DocumentsContract.Document.COLUMN_DOCUMENT_ID, DocumentsContract.Document.COLUMN_DISPLAY_NAME }, null, null, null);
                if (c != null) {
                    try {
                        while (c.moveToNext()) {
                            String id = c.getString(0), dn = c.getString(1);
                            if (dn == null) continue;
                            if (dn.equals(name)) target = DocumentsContract.buildDocumentUriUsingTree(tree, id);
                            else if (prefix.length() > 0 && dn.startsWith(prefix)) mine.add(new String[] { dn, id });
                        }
                    } finally {
                        c.close();
                    }
                }
                if (target == null) target = DocumentsContract.createDocument(cr, parent, call.getString("mime", "application/octet-stream"), name);
                if (target == null) throw new Exception("createDocument");
                byte[] bytes = Base64.decode(data, Base64.DEFAULT);
                OutputStream os;
                try {
                    os = cr.openOutputStream(target, "wt");
                } catch (Exception e) {
                    os = cr.openOutputStream(target);
                }
                if (os == null) throw new Exception("openOutputStream");
                try {
                    os.write(bytes);
                    os.flush();
                } finally {
                    os.close();
                }
                // الأقدم بعد keep نسخة يُحذف (الأسماء مؤرّخة فالترتيب الأبجدي = الزمني)
                Collections.sort(mine, (a, b) -> b[0].compareTo(a[0]));
                for (int i = Math.max(0, keep - 1); i < mine.size(); i++) {
                    try {
                        DocumentsContract.deleteDocument(cr, DocumentsContract.buildDocumentUriUsingTree(tree, mine.get(i)[1]));
                    } catch (Exception ignored) {
                    }
                }
                JSObject r = new JSObject();
                r.put("name", name);
                r.put("bytes", bytes.length);
                call.resolve(r);
            } catch (SecurityException e) {
                call.reject("انتهى إذن المجلد — اختره من جديد", "NOPERM");
            } catch (Exception e) {
                call.reject("writeFolder: " + e.getMessage());
            }
        }).start();
    }

    /* ---------- التحديث داخل التطبيق ---------- */

    @PluginMethod
    public void download(final PluginCall call) {
        final String url = call.getString("url");
        final String name = call.getString("name", "update.apk");
        if (url == null) {
            call.reject("no url");
            return;
        }
        new Thread(() -> {
            HttpURLConnection con = null;
            try {
                String u = url;
                for (int hop = 0; hop < 6; hop++) {
                    con = (HttpURLConnection) new URL(u).openConnection();
                    con.setInstanceFollowRedirects(false);
                    con.setConnectTimeout(15000);
                    con.setReadTimeout(30000);
                    con.setRequestProperty("User-Agent", "gas-agent-app");
                    con.setRequestProperty("Accept", "application/octet-stream");
                    int code = con.getResponseCode();
                    if (code >= 300 && code < 400 && con.getHeaderField("Location") != null) {
                        u = new URL(new URL(u), con.getHeaderField("Location")).toString();
                        con.disconnect();
                        continue;
                    }
                    if (code != 200) throw new Exception("HTTP " + code);
                    break;
                }
                long total = con.getContentLengthLong();
                File f = cacheFile("update", name);
                InputStream in = con.getInputStream();
                FileOutputStream os = new FileOutputStream(f);
                long loaded = 0, lastEmit = 0;
                try {
                    byte[] buf = new byte[32768];
                    int n;
                    while ((n = in.read(buf)) > 0) {
                        os.write(buf, 0, n);
                        loaded += n;
                        long t = System.currentTimeMillis();
                        if (t - lastEmit > 200) {
                            lastEmit = t;
                            JSObject p = new JSObject();
                            p.put("loaded", loaded);
                            p.put("total", total);
                            notifyListeners("download", p);
                        }
                    }
                } finally {
                    os.close();
                    in.close();
                }
                if (total > 0 && loaded != total) throw new Exception("انقطع التنزيل");
                JSObject r = new JSObject();
                r.put("path", f.getAbsolutePath());
                r.put("bytes", loaded);
                call.resolve(r);
            } catch (Exception e) {
                call.reject("تعذّر التنزيل: " + e.getMessage(), "DOWNLOAD");
            } finally {
                if (con != null) con.disconnect();
            }
        }).start();
    }

    @PluginMethod
    public void installApk(PluginCall call) {
        try {
            File f = new File(call.getString("path", ""));
            if (!f.exists()) {
                call.reject("الملف غير موجود");
                return;
            }
            JSObject r = new JSObject();
            String pkg = getContext().getPackageName();
            if (Build.VERSION.SDK_INT >= 26 && !getContext().getPackageManager().canRequestPackageInstalls()) {
                Intent s = new Intent(Settings.ACTION_MANAGE_UNKNOWN_APP_SOURCES, Uri.parse("package:" + pkg));
                tryStart(s);
                r.put("needPermission", true);
                call.resolve(r);
                return;
            }
            // توقيع الملف المنزَّل يجب أن يطابق المثبّت، وإلا يفشل المثبّت برسالة غامضة («تعارض الحزمة»)
            if (!call.getBoolean("force", false) && signMismatch(f)) {
                r.put("mismatch", true);
                call.resolve(r);
                return;
            }
            Uri u = FileProvider.getUriForFile(getContext(), pkg + ".fileprovider", f);
            Intent i = new Intent(Intent.ACTION_VIEW);
            i.setDataAndType(u, "application/vnd.android.package-archive");
            i.addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION | Intent.FLAG_ACTIVITY_NEW_TASK);
            getContext().startActivity(i);
            r.put("started", true);
            call.resolve(r);
        } catch (Exception e) {
            call.reject("installApk: " + e.getMessage());
        }
    }

    /** true فقط إن قُرئ التوقيعان واختلفا (عند تعذّر القراءة لا نمنع التثبيت) */
    @SuppressWarnings("deprecation")
    private boolean signMismatch(File f) {
        try {
            PackageManager pm = getContext().getPackageManager();
            android.content.pm.PackageInfo a = pm.getPackageArchiveInfo(f.getAbsolutePath(), PackageManager.GET_SIGNATURES);
            android.content.pm.PackageInfo b = pm.getPackageInfo(getContext().getPackageName(), PackageManager.GET_SIGNATURES);
            if (a == null || b == null || a.signatures == null || b.signatures == null || a.signatures.length == 0 || b.signatures.length == 0) return false;
            if (a.packageName != null && !a.packageName.equals(b.packageName)) return true;
            return !a.signatures[0].equals(b.signatures[0]);
        } catch (Exception e) {
            return false;
        }
    }

    /** يفتح رابطًا في المتصفح (تنزيل نسخة إلى «التنزيلات» عند الانتقال من نسخة تجريبية) */
    @PluginMethod
    public void openUrl(PluginCall call) {
        String url = call.getString("url", "");
        if (!url.startsWith("https://")) {
            call.reject("رابط غير صالح");
            return;
        }
        Intent i = new Intent(Intent.ACTION_VIEW, Uri.parse(url));
        i.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
        JSObject r = new JSObject();
        r.put("ok", tryStart(i));
        call.resolve(r);
    }

    /* ---------- القفل ---------- */

    private static final int AUTHS = BiometricManager.Authenticators.BIOMETRIC_WEAK | BiometricManager.Authenticators.DEVICE_CREDENTIAL;

    @PluginMethod
    public void authAvailable(PluginCall call) {
        JSObject r = new JSObject();
        BiometricManager bm = BiometricManager.from(getContext());
        r.put("available", bm.canAuthenticate(AUTHS) == BiometricManager.BIOMETRIC_SUCCESS);
        r.put("biometric", bm.canAuthenticate(BiometricManager.Authenticators.BIOMETRIC_WEAK) == BiometricManager.BIOMETRIC_SUCCESS);
        call.resolve(r);
    }

    @PluginMethod
    public void auth(final PluginCall call) {
        final String title = call.getString("title", "فتح وكيل الغاز");
        final String sub = call.getString("subtitle", "");
        getActivity().runOnUiThread(() -> {
            try {
                FragmentActivity act = (FragmentActivity) getActivity();
                BiometricPrompt bp = new BiometricPrompt(act, ContextCompat.getMainExecutor(getContext()), new BiometricPrompt.AuthenticationCallback() {
                    @Override
                    public void onAuthenticationSucceeded(BiometricPrompt.AuthenticationResult result) {
                        JSObject r = new JSObject();
                        r.put("ok", true);
                        call.resolve(r);
                    }

                    @Override
                    public void onAuthenticationError(int code, CharSequence msg) {
                        JSObject r = new JSObject();
                        r.put("ok", false);
                        r.put("code", code);
                        r.put("message", msg != null ? msg.toString() : "");
                        call.resolve(r);
                    }
                });
                BiometricPrompt.PromptInfo.Builder b = new BiometricPrompt.PromptInfo.Builder()
                    .setTitle(title)
                    .setAllowedAuthenticators(AUTHS);
                if (sub.length() > 0) b.setSubtitle(sub);
                bp.authenticate(b.build());
            } catch (Exception e) {
                JSObject r = new JSObject();
                r.put("ok", false);
                r.put("code", -1);
                r.put("message", e.getMessage());
                call.resolve(r);
            }
        });
    }

    @PluginMethod
    public void privacy(final PluginCall call) {
        final boolean on = Boolean.TRUE.equals(call.getBoolean("on", false));
        getActivity().runOnUiThread(() -> {
            try {
                if (Build.VERSION.SDK_INT >= 33) getActivity().setRecentsScreenshotEnabled(!on);
                else if (on) getActivity().getWindow().addFlags(WindowManager.LayoutParams.FLAG_SECURE);
                else getActivity().getWindow().clearFlags(WindowManager.LayoutParams.FLAG_SECURE);
            } catch (Exception ignored) {
            }
            call.resolve();
        });
    }
}
