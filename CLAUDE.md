# CLAUDE.md — ذاكرة مشروع «وكيل الغاز»

> حدّث هذا الملف بعد كل دفعة عمل (ماذا تغيّر، الدوال المهمة، القرارات). المرجع الكامل: وثيقة البناء الشاملة (gas-app-spec.md) التي أرسلها المستخدم.

## المستخدم وطريقة العمل
- صاحب المشروع مبرمج عراقي يكتب من الجوال بالعامية (وأحيانًا نص صوتي فيه أخطاء: «غناني»=قناني، «كشر»=قشر). **ردود قصيرة بالعربية**: ماذا عُمل، ماذا اختُبر، وماذا لم يُختبر (يحتاج جهازًا).
- لا تسأله إلا عن قرار هو صاحبه. التقنيات قرّرها أنت واذكرها باختصار.
- كل دفعة: كود ← اختبارات (Node + Playwright مع لقطات تراجعها بعينك) ← CLAUDE.md ← push ← CI ← نزّل الـAPK وأرسله.
- رسائل commit بالعربية ومختصرة. لا PR إلا بطلب. لا أسرار في الكود/المحادثة/الـcommits.
- الفرع الحالي للتطوير: `claude/dazzling-ride-gbjmks` (الـworkflow يبني `main` و`claude/**`).
- التطبيق: مستخدم واحد (متجول يبيع قناني الغاز)، بلا خادم، بلا تسجيل دخول، Local-first، يعمل بلا إنترنت.

## التقنيات والهيكل (القسم 4)
- Capacitor 7 (أندرويد) + HTML/CSS/JS خام بوحدات ES **بلا bundler**. appId: `com.gasagent.app` (لا يتغيّر أبدًا وإلا انكسر التحديث). الاسم: «وكيل الغاز».
- لا مكتبات واجهة في npm. devDependencies للأدوات فقط (أيقونات، خط، sharp، acorn).
- `android/` **غير مرفوع**: يُولَّد في CI بـ `npx cap add android` ثم `scripts/patch-android.sh` (ينسخ `native/droid/*.java` و`native/res/**` و`branding/android/res/**`، يضيف الأذونات وadjustResize، versionCode=رقم البناء، التوقيع).
- الملفات:
  - `www/index.html` سكربت مبكر (ثيم/حجم خط/قفل من `localStorage['gas.early']` + `window.__wv`) ثم `polyfill.js` ثم `app.js`.
  - `www/css/app.css` نظام التصميم كله (متغيرات فاتح/داكن، `--rail` للتابلت ≥900px، `--safe-b/--safe-t`).
  - `www/js/util.js` بلا DOM: `uid, toLatin, parseIntSafe, fmtNum, fmtMoney, amountWords, numberWords, normAr, esc, dayKey, startOfDay, daysBetween, fmtDate, fmtTime, relDays, countWord`.
  - `www/js/store.js` IndexedDB + ذاكرة: `open, all, allRaw, get, put, write, remove, restore, undo, on, ver, getSettings, setSettings, snapshot, status, TABLES, SCHEMA_VER`.
  - `www/js/ui.js`: `icon, loadSprite, toast, openSheet, topSheet, closeTopSheet, confirmBox, stepper, quickNums, stepperSet, moneyVal, moneyHint, hydrateMoney, initUi`.
  - `www/js/views.js` الشاشات: كل شاشة `(params, ctx) → { tab, title, back?, html }` في `ROUTES`.
  - `www/js/forms.js` جدول `actions` (data-act) وجدول `forms` (data-form) + `bindForms(ctx)` + شيت «سجّل».
  - `www/js/app.js` الموجّه والرسم والثيم وزر الرجوع والإقلاع. `window.__app = { store, ui, util, ctx, actions, forms }` للاختبار.
  - `www/js/fx.js` الاهتزاز `haptic(kind)` + `sfx` (الأصوات في المرحلة 1).
  - `native/droid/MainActivity.java` (OVER_SCROLL_NEVER + تسجيل DroidPlugin)، `DroidPlugin.java` (`setBars` لألوان أشرطة النظام).
  - `scripts/`: `build-icons.mjs` + `icons.json` (sprite)، `copy-fonts.mjs` (Cairo)، `build-app-icon.mjs` (أيقونة التطبيق)، `patch-android.sh`، `ci-keystore.sh`، `ci-release.sh`.
  - **المرحلة 1** (كلها بلا bundler، تُقرأ الإضافات الأصلية من `window.Capacitor.Plugins.X` مباشرة):
  - `calc.js` نقي: `effect(m)` جدول الأثر، `compute(data,{now})` ← `{F,E,AF,H,owned,expectedOwned,cash,debtTotal,…, cust[id]{B,H,status,debtDays,need,…}, fac[id]{FB,AF}, days[dayKey], today, after[mvId], issues, moves}`، `priceFor/costFor/planPeriod/activePeriod/groupByDay/sumDays`.
  - `parser.js` نقي: `parse(text, ctx)`، `buildIndex(list,isFactory)`، `wordsToNumber`، `tokenize`.
  - `kinds.js`: `KIND` (اسم/أيقونة/لون لكل نوع)، `describe(m,who)` جملة السجل، `toastText`، `bottles/empties` (المثنى «قنينتين/قشرتين»)، `GROUPS`.
  - `model.js` طبقة المجال (مخزّنة حتى أول كتابة عبر `store.ver()`): `ix()`، `customers/factories/regions`، `cstat/fstat`، `searchCustomers`، `parseCtx()`، `priceNow/costNow/currentPeriod/savePeriod`، **`record(mv,{newCustomer,walkIn,newFactory})`** (كتابة ذرّية + سطر سجل)، `updateMove/removeMove`، `saveCustomer(rec, openings)`، `deleteCustomer`، `movesOf`، `sameName`. «زبون عابر» سجل داخلي `walkIn:true` مخفي من القوائم.
  - `sheets.js` شيتات الحركات: `saleSheet, moneySheet(kind), emptySheet, facSheet, expenseSheet, stockSheet(purchase|damage|adjust), detailSheet, todaySheet, checkSheet, alertsSheet, editMove, deleteMove` + `avatar, balanceText`. كل شيت يحدّث أجزاءه فقط (لا إعادة رسم أثناء الكتابة).
  - `rec.js` شيت «سجّل»: `recSheet(prefill)`، `plan(r, st)` (نتيجة المحلّل ← حركة جاهزة + أسطر المعاينة + الناقص)، `origWords` (الاسم الجديد بإملاء المستخدم). Enter = تأكيد، ↑↓ = السجل، ذاكرة الأسماء المستعارة.
  - `editors.js`: `customerForm` (مع الأرصدة الافتتاحية)، `confirmDeleteCustomer`، `regionForm`، `moveRegion`، `priceForm({table:'prices'|'fillPrices', factoryId?})`، `factoryForm`، `orderForm`، `noteForm` (شرائح وقت: غدًا 9ص، الخميس…).
  - `backup-core.js` نقي (يُختبر في Node): `pack/unpack` (البصمة SHA-256 على نص payload حرفيًا)، `encode/decode` (gzip بـCompressionStream وإلا JSON)، `mergePlan`، `toB64/fromB64`.
  - `backup.js`: `autoDaily()` (نسخة يومية عند الإقلاع، يُحتفظ بـ7 + 3 «قبل الاستعادة»)، `listInternal/readInternal`، `exportFile()` (أصليًا `Droid.saveFile` ← نافذة «حفظ باسم»؛ متصفحًا تنزيل)، `readPicked(file)`، `applyRestore(r,'replace'|'merge')`. النسخ الداخلية: `Filesystem` Directory.DATA/backups أصليًا، وقاعدة IndexedDB `gas-backups` في المتصفح.
  - `views.js` الشاشات: home, customers(/late|held…), customer/:id, stock, more, settings, regions, prices, log (+السلة)، welcome، backup، dev (مخفية، للاختبار). `LIVE[sel]` أجزاء تُحدَّث وحدها أثناء البحث (`data-live`). يصدّر المساعدات (`emptyState, sectionHead, mvRow, timeline, custRow, moreItem, seg…`).
  - **المرحلة 2:** `views2.js` (`ROUTES2` تُدمج في ROUTES داخل app.js): factories, factory/:id, reports, expenses, notes, route, notify. `repRange(st)`، `runReport`، `reportCsv`، `noteGroups`، `routeList`.
  - `notify-plan.js` نقي: `NOTIF_TYPES`، `prefsOf(settings)` (`settings.notif`)، **`plan(d, now)`** قائمة الإشعارات المستقبلية، `thresholds(x, s, factories, prev)` (مرة لكل عبور حد)، `summaryText`.
  - `notify.js`: `initNotify(ctx)`، `reschedule()` (يلغي معلّقاتنا 1000–8999 ويجدول من جديد، بعد كل كتابة بـ1.5ث وعند resume)، `upcoming()`، `ensurePermission`، `banner` (تنبيه علوي حين التطبيق ظاهر)، `openSystem(kind)` ← `Droid.openSettings`، `test()`، `pickTime(k)`.
  - **المرحلة 3:**
  - `escpos.js` نقي: `toMono(rgba,w,h)`، `trimBottom`، `raster(mono,{band,feed,cut})` (ESC @ + أشرطة `GS v 0` بـ128 سطرًا + ESC d)، `imageToEscpos`، `PAPER {58:384, 80:576}`.
  - `receipt.js`: محرّك كتل (`center/text/kv/sep/gap/big/table`) يُقاس ثم يُرسم على canvas (RTL، Cairo بعد `fontsReady()`، بلا roundRect). `moveBlocks(m)` (بيع/تسديد/دين/له علينا/إرجاع/قشر: الدين قبل/بعد، الأمانة، المبلغ بالحروف)، `statementBlocks(custId, 'month'|'3m'|'all')` ← `{blocks, rows, closing}`، `demoBlocks()`، `draw(spec, forPrint)` (المعاينة scale 2، الطباعة 1)، `RECEIPT_KINDS`.
  - `print.js`: `printSpec(spec)` المسار الوحيد للطباعة (طابور JS + `Printer.print` الأصلي)، `printMove(id)`، `listPrinters`، `initPrint()` = الطباعة التلقائية بعد بيع/تسديد عبر **`M.onRecorded(fn)`** (هوك في model.record). في المتصفح يحفظ `PR.last.job` للاختبار.
  - `share.js`: `shareFile`، `waImage(phone,name,b64)` (Droid.whatsapp مع jid)، `waText` (أصليًا api.whatsapp.com، متصفحًا wa.me)، `sms`، `fillTemplate/reminderText` (قالب `settings.waTemplate`: {الاسم} {المبلغ} {الأمانة} {المحل})، `pickContact`، `exportContacts`. `SH.last.op` للاختبار.
  - `sheets3.js`: `receiptSheet(mvId)`، `statementSheet(custId)`، `waSheet(custId)`، `searchAll(q)`/`searchSheet(ctx)` (البحث الشامل: زبائن، معامل، مناطق، ملاحظات).
  - `voice.js`: `supported/start(h)/stop/cancel/listening` — أصليًا `Plugins.Voice` (أحداث partial/final/level/state/error)، متصفحًا `webkitSpeechRecognition`. في rec.js: نقرة = بدء/إيقاف، ضغط مطوّل ≥380ms = اضغط وتكلّم، سطر شرح قبل أول إذن (`gas.micAsked`)، نصيحة التعرف بلا إنترنت مرة (`gas.voiceTip`). `rec-voice` من ميكروفون شريط الرئيسية.
  - `lock-core.js` نقي: `sha256Pure` (احتياط)، `hashPin(pin,salt)`، `onWrong/waitLeft` (5 ثم 30ث)، `shouldLock(s, hiddenAt, now)`. `lock.js`: `initLock(ctx)` (قبل أول رسم)، `lockNow`، `enable('device'|'pin')`، `disable`، `pinSetup`، `applyPrivacy` (Droid.privacy). الإعدادات: `lock, lockMode, lockHash, lockSalt, lockLen, lockAfter, hideAmounts`. لوحة القفل `#lock` في index.html، والمحاولات في `localStorage['gas.lockFail']`.
  - `update-core.js` نقي: `REPO`، `parseBuild('build-N')`، `pickRelease`، `isNewer`، `fetchJson` (15ث × 3 محاولات، 404 = null). `update.js`: `initUpdate` (أصليًا كل 6 ساعات)، `checkNow`، `updateSheet` (نسخة `update-point` + المجلد ← `Droid.download` بتقدّم ← `Droid.installApk`). `build-info.json` يكتبه patch-android.sh (`{build, signed}`) فيُحذَّر إن كانت المثبّتة تجريبية.
  - `backup.js` أضيف: `pickFolder/forgetFolder/writeExternal` (`settings.extFolder {uri,name,lost}`، ملف باليوم `gas-backup-YYYY-MM-DD.json.gz` ويُحتفظ بـ30)، `shareBackup()`، `makeInternal('update')`. `autoDaily()` يكتب للمجلد أيضًا، ويُستدعى عند الإقلاع وعند `App.pause`.
  - `views3.js`: `#/printer` (اختيار الطابعة، 58/80 ملم، الطباعة التلقائية، سطرا الوصل `receiptLine/receiptThanks`)، `#/security` (القفل والمهلة وإخفاء المبالغ). `forms3.js`: إجراءات المرحلة 3 تُدمج في `actions` + `custMenuItems`.
  - **المرحلة 4:**
  - `#/update` (في views3.js) شاشة «تحديث التطبيق»: النسخة المثبّتة، «ابحث عن تحديث»، «نزّل وثبّت» (نسخة احتياطية ← `Droid.download` بشريط تقدّم ← `Droid.installApk`)، ودليل الانتقال (4 خطوات) إن كانت المثبّتة تجريبية أو التوقيع مختلفًا (`installApk` يرجع `{mismatch:true}` بمقارنة التواقيع)، و`Droid.openUrl` للتنزيل بالمتصفح. `settings.updAuto` للفحص التلقائي.
  - `dims.js`: بُعدا النوع والمكان في الشيتات (`initDims/typeField/locField/bindDims/dimsOf/avail/availLine`) + `transferSheet` (تحميل/تنزيل بين السيارة والمخزن). آخر مكان لكل مجموعة في `localStorage gas.loc.<group>`.
  - `views4.js`: `#/types` (الأنواع + تفعيل المخزن + `locCard`)، `#/export` (Excel كامل بفترة، وCSV لكل جدول)، و`typesCard()` للمخزون. `forms4.js`: `typeForm` و`actions4` (type-new/edit، transfer، export-xlsx/csv).
  - `xlsx.js` نقي: `crc32`، `zipStore` (zip بلا ضغط)، `buildXlsx(sheets)` (RTL، رأس مجمّد، فلتر، `#,##0`، نصوص مضمّنة)، `toCsv` (BOM). `export.js`: `workbook(range)` (ملخص، الزبائن، الحركات، المعامل، المصروفات، المخزون) عبر `BK.saveBytes`.
  - التابلت ≥1100px (app.js): `MASTER` = زبون/معمل يُرسم بجانب قائمته (`.split > .pane-list + .pane-main`)، والرئيسية `wide` بعمودين (`.cols > .col-a/.col-b`).
  - model.js: `types/typeId/multi/typeName/tstat/useWh/LOC_NAME/stockAt/saveType/setDefaultType`، و`priceNow/costNow` تأخذ النوع.
  - الأصلي: `VoicePlugin.java` («Voice»)، `PrinterPlugin.java` («Printer»: list/print/settings، SPP بثلاث طرق اتصال ومحاولتين)، `ContactsPlugin.java` («Contacts»: pick بلا إذن، export بـapplyBatch وتخطي الموجود)، و`DroidPlugin` أضيف: share, whatsapp, sms, pickFolder, folderOk, writeFolder, download, installApk, authAvailable, auth (androidx.biometric BIOMETRIC_WEAK|DEVICE_CREDENTIAL), privacy.
  - **إصدار 10:**
  - `config.js`: `SUPABASE_URL/SUPABASE_KEY` (عامّان؛ فارغان = وضع محلي بلا حسابات). للاختبار: `localStorage['gas.sb'] = {url,key}`.
  - `sync.js` (على نمط taha): `available/connected/gateRequired/loading/isManager/user`، `isSetup/setup({shop,display,username,password,keepLocal})/login/logout/refreshMe`، الفريق `loadTeam/teamList/createHelper/updateUser/deleteUser`، `syncNow({loud})` (سحب بتداخل 5ث ثم رفع 300/دفعة)، `start()` (استطلاع 4ث، Realtime broadcast `gas-<ws>`، online/visibility)، نبضة كل 3 أيام، `onStatus/onSessionLost/onRemoteLogs`. RPC على `/rest/v1/rpc/<fn>`؛ مفتاح `sb_publishable_` لا يُرسل في Authorization.
  - `supabase/schema.sql`: جداول workspaces/users/sessions/records/heartbeat بـRLS بلا سياسات، والوصول بدوال RPC فقط (`setup_workspace` مرة واحدة للمشروع، `is_setup, login` (قفل 15د بعد 8 أخطاء)، `me, logout, users_list, user_create, user_update, user_delete, sync_pull, sync_push, heartbeat`). الإعدادات المشتركة (kind=settings) للمدير فقط.
  - store.js: `SHARED_KEYS` (إعدادات المحل التي تُزامَن)، حالة `sync {cfg,lastPull,ready,dirty,setTs}` في META، كل كتابة محلية تُعلَّم `dirty` في المعاملة نفسها، `by` في سطر السجل، `applyRemote` (الأحدث updatedAt يفوز، المعلّق الأحدث يبقى)، `wipeAll` (دخول/خروج)، `markAllDirty` (الإعداد من جهاز فيه بيانات)، `replaceAll` في وضع المزامنة يجدّد الطوابع ويحذف ناعمًا ما ليس في النسخة. المساعد لا يرفع الإعدادات المشتركة.
  - `views5.js`: `#/login` (دخول، أو «الإعداد الأول» إن لم تُعدّ المساحة)، `#/cloud-wait` (قبل أول سحب)، `#/account` (الحالة، زامن، خروج بتحذير المعلّق، الفريق للمدير: إضافة/تعديل/إيقاف/حذف)، `cloudBtn/paintCloud` مؤشر السحابة بالشريط العلوي. البوابة في `render()` (app.js)، والترحيب للمدير فقط.
  - `rec.js` `bindRecButton()`: ضغط مطوّل ≥300ms على `.tab-rec` = يفتح «سجّل» ويبدأ التسجيل فورًا (اضغط وتكلّم)، والنقرة تفتح الشيت. لا سؤال قبل الإذن. النص لا يُمسح بنتيجة فارغة (أصليًا وفي JS).
  - `#/voice` (views4.js «الصوت بلا إنترنت»): `V.langStatus()` ← installed/pending/downloadable/online/unsupported، `V.downloadLang()` (أندرويد 13+ `triggerModelDownload`، وإلا إعدادات الإدخال الصوتي)، `V.onDownload`. VoicePlugin يعيد استعمال المعرّف، ويفضّل on-device/offline حين تكون العربية منزّلة (prefs `gas.voice`)، ويرجع للشبكة أو ar-SA عند الخطأ 12/13.
  - الأصوات من مستودع المستخدم taha (5 فقط): `tap, success, error, person, notify` و`ALIAS` في fx.js (البيع/الدين/القشر… = success). `wireTapSounds()` صوت لمس للأزرار. قناة الإشعارات صارت `gas-alerts-2`.
  - الرئيسية: الكارد الأخضر `.hero.flush` ملتصق بالشريط العلوي (`html.home-top`)، وأُزيل شريط «سجّل».
  - `forms.js` كل الإجراءات (`data-act`): الحركات (`sale/payment/debt/credit/refund/empty/empty-lend/fac-send/fac-recv/expense` مع `data-cid`)، الزبائن، المناطق، الأسعار، السجل، الترحيب (`forms.welcome`)، النسخ (`bk-*`). `<input data-setting="k">` يُحفظ عند change. `ctx.run(name)` لتشغيل إجراء من شاشة.

## نمط الكود (مجرّب)
- التنقل: `data-href="#/x"` + مستمع واحد (لا `<a href="#">`). `ctx.go(path)` يستعمل `location.replace` ومكدّسًا داخليًا `stack`؛ التبويبات الجذرية (home/customers/stock/more) تفرّغ المكدّس.
- زر الرجوع (أندرويد `App.backButton`، وEscape في المتصفح): يغلق الشيت أولًا ← يرجع في المكدّس ← للرئيسية ← في الرئيسية «اضغط مرة أخرى للخروج».
- حالة الشاشات تُحفظ عند الرجوع: `ctx.state(key, defaults)` (الفلتر، البحث عبر `data-bind="customers.q"`، التمرير `scroll:<route>`).
- الرسم: `schedule(soft)` مجمّع في rAF، و`soft` لا يرسم أثناء الكتابة في حقل داخل `#view` (يؤجَّل لـ focusout). تغيّر store ← `schedule(true)`.
- **أي حقل مبلغ جديد يلزمه `data-money`** (+ `inputmode="numeric"`): المستمع المفوَّض في ui.js يكتب تحته المبلغ بالحروف، يقبل الهندي، ويضع الفواصل مع حفظ المؤشر. بعد رسم HTML فيه قيم: `hydrateMoney(root)`.
- الأيقونات: `icon('cash')` ← `<use href="#i-cash">` من sprite محقون في `#sprite`. لإضافة أيقونة: أضفها في `scripts/icons.json` ثم `npm run icons`. لا رسم يدوي.
- توافق WebView القديم: لا `?.` ولا `??` ولا `||=` ولا await في المستوى الأعلى ولا `import()` (يفحصها `tests/syntax.test.mjs` بـ ES2019). CSS: لا inset ولا خصائص منطقية ولا gap مع flex ولا :is/:where/:has ولا transform في :active (يفحصها `tests/css.test.mjs`).

## نموذج البيانات (القسم 5) — مختصر
- كل سجل: `id, createdAt, updatedAt, deleted`. المال والكميات أعداد صحيحة (دينار).
- **الحركات `movements` مصدر الحقيقة**: المخزون والديون والأرصدة تُشتق ولا تُخزَّن. التصحيح بحركة `adjust`. كل حركة تحفظ `unitPrice` (و`unitCost`) لحظة التسجيل.
- الجداول (stores): `regions, customers, factories, cylTypes, prices, fillPrices, movements, orders, notes, log` + `meta` (سجل `settings`). نوع قنينة افتراضي «قنينة منزلية» يُنشأ عند أول إقلاع.
- المرحلة 4: الحركة تحمل `typeId` (بلا = الافتراضي `settings.defaultTypeId`) و`loc` (`car` افتراضي | `wh`)، والنوع `transfer {full, empty, from, to}` بلا أثر على المجاميع. `compute` يرجع `types[tid] = {F,E,AF,H,car:{F,E},wh:{F,E}}` و`locs` و`defT` و`cust[id].Ht` و`fac[id].AFt`. السعر الخاص للزبون للنوع الافتراضي فقط، ونوع بلا سعر تعبئة = null. الإعدادات: `useWarehouse, defaultTypeId, stockOpeningType, updAuto, exportRange, lastExportAt`.
- أنواع الحركات: sale, sale_noempty, empty_return, payment, debt, credit, refund, fac_send, fac_recv, fac_swap, fac_pay, fac_debt, purchase, adjust, damage, expense, cash_in, cash_out. `opening:true` = رصيد افتتاحي يؤثر على B/H/FB دون المخزون والنقد.
- المرحلة 2: `damage` بـ`fromAF:true` = رفضها المعمل (AF−n، ينقص «كل ما أملكه»). حركة الاستلام تحمل `orderId` (الطلبية)، والمستلم مشتق: `x.ord[id] = {received,left}` و`M.orderState(o)` (planned/partial/done/cancelled؛ `cancelled`/`closed` على سجل الطلبية). `x.fac[id]` فيه `sent, recv, swapped, rejected, paid, recvMonth, quota`. المعمل: `quota`, `debtAlert`. الملاحظة: `{text, customerId?, factoryId?, remindAt?, done, doneAt}`. `M.record(mv, {also:[mv…]})` حركات مرافقة في المعاملة نفسها.
- رموز الأثر (القسم 6.2): F ممتلئ، E قشر، AF عند المعمل، H(c) أمانة عند الزبون، B(c) رصيد الزبون (+ = يطلبه المتجول)، FB(f) رصيد المعمل (+ = المعمل يطلبنا)، CASH.
  - sale(n,e): F−n, E+e, H+(n−e), B+(amount−discount−paid), CASH+paid. sale_noempty: F−n, H+n.
  - empty_return(e): E+e, H−e. payment(a): B−a, CASH+a. debt: B+a. credit: B−a (+CASH إن نقدًا). refund: B+a, CASH−a.
  - fac_send(e): E−e, AF+e. fac_recv(n): F+n, AF−n, FB+n×fill−paid. fac_swap(n): F+n, E−n, FB+n×fill−paid. fac_pay: FB−a, CASH−a. fac_debt: FB+a.
  - كل القناني = F+E+AF+H ثابت إلا بالشراء/التلف/التسوية (فحص سلامة).
- التسديد الزائد = حركة `payment` واحدة تجعل B سالبًا («له علينا»).

## التخزين والحفظ (القسم 17) — ما بُني
- كل كتابة: معاملة واحدة `durability:'strict'` مع سطر `log`، ولا نجاح قبل `oncomplete`. `put/write` ترجع `{ rec(s), undo }`، و`store.undo(token)` يعيد الحالة السابقة (السجل الجديد يُحذف ناعمًا ويُعلَّم سطر السجل `undone`).
- مرآة Write-Ahead: آخر 200 حركة في `localStorage['gas.wal']` تُكتب **قبل** IndexedDB وتُستعاد عند الإقلاع إن نقصت (`status.recovered`).
- `navigator.storage.persist()` عند الإقلاع (`status.persisted`). داخل أندرويد البيانات في ذاكرة التطبيق الخاصة.
- `schemaVer` + `MIGRATIONS[n]` في store.js (فارغة حاليًا، SCHEMA_VER=1). لا تكسر بيانات قديمة.
- `snapshot()` جاهزة للنسخ الاحتياطي (تشمل المحذوف، بلا رمز القفل).

## محلّل «سجّل» (القسم 9) — للمرحلة 1
- `parser.js` دالة نقية `parse(text, ctx)` بلا DOM، تُختبر في Node (`tests/parser.test.mjs`، 25+ جملة من 9.10 و23.1).
- المراحل: تطبيع (`normAr` + جدول FIX للأخطاء الصوتية) ← تقطيع ← أرقام بالكلمات (`wordsToNumber`، عامية عراقية) ← الأسماء المعروفة أولًا (fuzzy: تام/بادئة/Levenshtein، الكلمات المستهلكة تُزال) ← النية بالكلمات المفتاحية ← الافتراضات ← الثقة.
- قاعدة الآلاف: في سياق المال فقط، رقم < 1000 = آلاف («دفع 25» = 25,000). لا تُسجَّل حركة بلا ضغط «تأكيد».
- «أطلبه» = هو مدين لي (debt). «يطلبني» = أنا مدين له (credit). «انطاني + مبلغ» = تسديد، «انطاني + قشر» = إرجاع قشر.

## البناء والتوقيع (القسم 19) — القرار المعتمد
- `.github/workflows/build-apk.yml`: Node 20، Java 21، `npm ci` ← `npm test` ← `cap add/sync` ← `ci-keystore.sh` ← `patch-android.sh` ← `assembleRelease` ← `ci-release.sh`.
- **التوقيع الثابت (من المرحلة 4 بلا حاجة لأي سر)**: `ci-keystore.sh` بالترتيب: `KEYSTORE_B64`+`KEYSTORE_PASS` (طريقة الوثيقة) ← مفتاح موجود في المسودة الخاصة `signing-key` (`release.keystore.enc` وكلمته من الملف `release.keystore.pass` (عنوانه keystore.pass) إن وُجد وإلا من السر `KEYSTORE_PASS`) ← إنشاء مفتاح جديد (بكلمة `KEYSTORE_PASS` إن وُجد، وإلا كلمة عشوائية تُحفظ في `keystore.pass` بالمسودة). المفتاح المحفوظ يغلب دائمًا. فكل بناء = `build-N` (`--latest`) والتحديث داخل التطبيق يعمل. لا يمرّ أي مفتاح عبر المحادثة.
- النسخ test-3…test-6 موقّعة بمفاتيح مؤقتة: الانتقال منها مرة واحدة (نسخة احتياطية ← إزالة ← تثبيت ← «عندي نسخة احتياطية» في الترحيب).
- النسخ الموقّعة: وسم `build-<run_number>`، ملف `gas-agent.apk`، `versionCode`=`versionName`=رقم التشغيل. المستودع عام فالتحديث داخل التطبيق (المرحلة 3) يقرأ `releases/latest` منه مباشرة.
- لا تحذف مسودة `signing-key` ولا تغيّر `KEYSTORE_PASS`، وإلا انكسر التحديث فوق النسخ المثبّتة.

## الاختبار
- فحص Java محليًا بلا Android SDK: `android-all` من Robolectric (Maven Central) + `com.capacitorjs:core` aar + بدائل صغيرة لـ androidx (maven.google.com محجوب هنا) ← `javac` (انظر سجل المرحلة 3).
- `npm test` (147) ← `phase4` (الأنواع والمكان والنقل، السعر/التكلفة لكل نوع، المحلّل بالنوع، crc32/zip/xlsx/CSV) + `phase3` (escpos، iqPhone، التحديث، القفل) + `words` (amountWords) + `calc` (21+: الأثر، FIFO، الأسعار، 50k حركة) + `parser` (72: كل جمل 9.10 و23.1) + `backup` (تصدير←استعادة، التلف، الدمج) + `report` (رفض المعمل، الحصة، الطلبيات، تقرير الفترة) + `notify` (تخطيط كل أنواع الإشعارات والعتبات) + `syntax` + `css`.
- `phase5.mjs` (9 خطوات، إصدار 10): المزامنة بجهازين (مدير + مساعد) ضد PostgREST محلي — تعمل فقط مع `SB_REST=http://127.0.0.1:54330` (Postgres 16 بـ`initdb -A trust` + أدوار anon/authenticated + مخطط `extensions` + `psql -f supabase/schema.sql`، وPostgREST 12؛ امسح الجداول قبل التشغيل). طلبات `http://sb.test/rest/v1/*` تُحوَّل بـ`ctx.route`.
- `npm run e2e` ← `tests/e2e/run.mjs` + `phase2.mjs` + `phase3.mjs` + `phase4.mjs` + `phase5.mjs` (68 خطوة؛ `ONLY=3,4` لتشغيل مراحل بعينها (1،2،3،4،t)؛ المرحلة 4: الأنواع، بيع بنوع، «سجّل» بالنوع، الأسعار لكل نوع، المخزن والنقل، الاستلام للمخزن وأساس الجرد، Excel يُفحص بـopenpyxl، التابلت بعمودين؛ المرحلة 3: الوصل والطباعة والمشاركة، كشف الحساب، تذكير واتساب بالقالب، البحث الشامل، إخفاء المبالغ، القفل برمز خاص، التحديث بردّ GitHub مُحاكى بـ`page.route`، الطباعة التلقائية، إرسال النسخة، الصوت بـ`webkitSpeechRecognition` مزيّف، الوصل بلا roundRect؛ المرحلة 2: معمل جديد، إرسال، طلبية، استلام مع رفض، دفع/دين ← تنبيه الحد، مصروف، التقارير وCSV، ملاحظة بتذكير، الجرس، الجولة، الإشعارات، الجرد المطابق)، والأصل (24 خطوة، Playwright، 390×844 DSF2 + تابلت 600 و1280): سيناريوهات 21.3 (الترحيب، بيع نقدي بـ«سجّل» مع زبون جديد، بيع بقشرة دينًا، تسديد زائد ← له علينا ← خصم، التراجع، 10 جمل + استعلام، البحث/الفلاتر/الرجوع، الحذف والسلة، تصدير ← مسح ← استعادة + دمج، النسخة اليومية) + اختبارات المرحلة 0 (الثيم، الخط، الرجوع، data-money، المُدرِج، IndexedDB، WAL، WebView قديم بلا roundRect ولا CompressionStream). `seed(page)` يتخطى الترحيب ببيانات سريعة. اللقطات في `tests/e2e/shots/` (أو `SHOTS_DIR`). انتبه: التوست السابق قد يبقى ظاهرًا — انتظر نصّه لا مجرد `.toast`.
- ما لا يُختبر إلا على جهاز: التعرف الصوتي الحقيقي (ar-IQ/ar-SA)، الطباعة بالبلوتوث، فتح واتساب بالصورة (jid)، جهات الاتصال، البصمة، كتابة المجلد الخارجي، تنزيل التحديث وتثبيته، الخصوصية في قائمة التطبيقات الأخيرة، وصول الإشعارات والتطبيق مغلق وصوت القناة والنقر عليها، استثناء البطارية/التشغيل التلقائي (`Droid.openSettings`)، المنبّهات الدقيقة، تأخّر الأصوات، الطباعة، روابط tel:/واتساب، جهات الاتصال، البصمة، الاهتزاز، زر الرجوع الأصلي، شاشة البداية، ألوان أشرطة النظام، نافذة «حفظ باسم» (`Droid.saveFile`)، نسخ Filesystem اليومية، التحديث فوق نسخة سابقة.

## دروس المولدة (القسم 22) — لا تكررها
1. لا `<a href="#">` للتنقل؛ منع contextmenu/dragstart عالميًا عدا الحقول؛ `-webkit-touch-callout:none`.
2. لا transform في `:active` للبطاقات الكبيرة؛ الشريط العلوي `translateZ(0)`.
3. الرجوع يحفظ حالة الشاشة. 4. لا إعادة رسم أثناء الكتابة. 5. صوت قناة الإشعارات ثابت: لتغييره معرّف قناة جديد (`gas-alerts-2`).
6. WebView قديم: لا inset/خصائص منطقية/flex gap، color-mix ببديل، polyfill لـroundRect، `window.__wv` معروض في الإعدادات.
7. الضغط المطوّل بزمن حقيقي (حد 50ms للإطار) — مطبّق في المُدرِج. 8. أصوات WAV حقيقية لا oscillator.
9. مفتاح توقيع ثابت من أول بناء. 10. `overscroll-behavior:none` على html + OVER_SCROLL_NEVER. 11. كل fixed يحتسب `--rail` والمنطقة الآمنة.
12. طباعة تلقائية بمسار واحد. 13. عرض لاتيني وقبول الهندي. 14. فترة بلا سعر = اسأل لا صفر. 15. الحركة تحفظ سعرها.
16–20. دفعات صغيرة، ردود قصيرة، لا «مسح كل البيانات»، إرشاد البطارية/التشغيل التلقائي لهواتف الشركات، فحص التحديث بمهلة 15ث و3 محاولات.

## سجل الدفعات
### المرحلة 0 — الأساس (2026-12-12)
- الهيكل، Capacitor 7، workflow البناء بالتوقيع الثابت، sprite أيقونات (88 من Tabler + Material propane_tank)، خط Cairo مضمّن (400/600/800)، نظام الألوان فاتح/داكن، حجم الخط 3 مستويات، الموجّه، الشريط السفلي/العمود الجانبي، الشيت السفلي (سحب للإغلاق)، التوست مع التراجع (6 ثوانٍ)، التأكيد، المُدرِج، store بـIndexedDB + WAL + undo، `amountWords` و`data-money`.
- أيقونة التطبيق (Adaptive + Monochrome + Legacy) من `branding/`، وشاشة البداية بـ SplashScreen API (أخضر + الرمز)، وإلغاء فرض edge-to-edge في أندرويد 15 (`values-v35`).
- شاشات المرحلة 0: الرئيسية (أرقام صفرية)، الزبائن (فارغة مع فلاتر)، المخزون، المزيد، الإعدادات، «تجربة المكوّنات» (`#/dev` — صفحة مؤقتة للمطوّر، تُحذف لاحقًا).
- مؤجَّل للمرحلة 1: الزر العائم ⚡ (الزر الأوسط «سجّل» يغني عنه حاليًا)، calc.js، parser.js، الأصوات، النسخ الاحتياطي.
- CI: أول بناء ناجح = التشغيل 3 (`test-3`، مفتاح مؤقت لأن السر KEYSTORE_PASS لم يُضف بعد). APK ≈ 3.2MB.
  - `android-actions/setup-android@v3` يفشل (يحاول تثبيت حزمة `tools` المحذوفة) ← حُذف، ونعتمد على SDK المثبّت في ubuntu-latest + قبول الرخص.
  - `.gitignore` يجب أن يكون `/android/` (مرسّخ للجذر) وإلا تجاهل `branding/android/res`.
  - من بيئة Claude: قراءة runs/jobs/logs مسموحة عبر `gh api`، لكن الأسرار (actions/secrets) ممنوعة — المستخدم يضيف `KEYSTORE_PASS` بنفسه.
  - تغييرات `*.md` فقط لا تشغّل البناء (paths-ignore).

### المرحلة 1 — القلب (2026-12-15)
- المستخدم كتب «المرحلة الثانية» = ثاني مرحلة بعد الأساس، أي **المرحلة 1 في الوثيقة** (القلب). المرحلة 2 القادمة: المعامل كاملة، التقارير، المصروفات، الملاحظات/التذكيرات، الجولة.
- الأصوات: 13 ملف WAV حقيقي من `@fastmotion/sfx` (CC0، ترخيص في `www/sounds/LICENSES.md`) بـ `npm run sounds` (ffmpeg: قص الصمت، تطبيع −1 dBFS، 44.1k أحادي). `fx.js`: `sfx.play/preview/hush/setVolume`، `fxFor(kind)` صوت+اهتزاز لكل حركة، يُفتح AudioContext بعد أول لمسة.
- محرّك الحسابات + المحلّل + كل شيتات الحركات + «سجّل» بمعاينة حيّة + الشاشات الحقيقية + الترحيب (4 خطوات: الاسم، السعر وسعر التعبئة، المخزون والمعمل، النقد) + النسخ الاحتياطي (يومي داخلي، تصدير، استعادة باستبدال يتطلب كتابة «استبدال» أو دمج، ونسخة «قبل الاستعادة» تلقائية).
- `store.replaceAll(data)` (يفرّغ مرآة WAL حتى لا تُعاد حركات قديمة، ويحفظ رمز القفل) و`store.mergeAll(changes, logText)` (يكتب السجلات بطوابعها الأصلية).
- قرارات: الاسم غير المعروف في «سجّل» = زبون جديد افتراضيًا (مع شرائح الأسماء القريبة للتبديل)؛ بيع بلا زبون ودفع كامل = «زبون عابر»؛ «دين جديد» اليومي = الزيادة الفعلية في الدين الموجب (البيع المخصوم من رصيد دائن ليس دينًا)؛ التوست يظهر أعلى الشاشة عند فتح شيت (`html.sheet-open`)؛ مفاتيح الأيام تُعرض بـ`fmtDay` (لا خامًا لأنها تنقلب في RTL).
- CSS: داخل الصفوف استعمل `>` (`.pt > span`) لأن `span` المتداخلة (ألوان الرصيد) كانت تصير block وتنكسر الأسطر.
- `DroidPlugin.saveFile` (ACTION_CREATE_DOCUMENT + `@ActivityCallback`) و`@capacitor/filesystem` أُضيفا — يُترجمان في CI فقط.

### المرحلة 2 — المعامل والتقارير والإشعارات (2026-12-16)
- المستخدم سأل «الم تكمل مرحلة 2» ← نُفّذت المرحلة 2 من الوثيقة كاملة في دفعة واحدة.
- المعامل: قائمة + صفحة المعمل (الرصيد، القشر عنده، سعر التعبئة الخاص به، إرسال/استلام/تبديل/دفع/دين يدوي، الحصة الشهرية بشريط، «ماذا سآخذ» بالتقدّم، كشف الحساب برصيد تراكمي). شيت المعمل: 5 أوضاع، آخر معمل محدد مسبقًا، «رفض المعمل منها» عند الاستلام (حركة damage مرافقة)، ربط الطلبية المفتوحة تلقائيًا.
- التقارير (يوم/أسبوع يبدأ السبت/شهر/مخصص مع تنقّل للسابق): المبيع، الربح على الورق والمحقّق (= الورق − الدين الجديد + التسديدات)، المقارنة بالفترة السابقة، أعمدة CSS (لا canvas)، أفضل 10 زبائن، الأكثر دينًا، أقدم الديون، المناطق، فئات المصروف، تصدير CSV (BOM لـExcel) عبر `BK.saveBytes`.
- المصروفات بالشهر والفئة. الملاحظات والتذكيرات (القادمة/المتأخرة/المنجزة، الجرس بشارة، بطاقة في الرئيسية وصفحة الزبون). جولة اليوم (مناطق متعددة تُحفظ في `settings.routeRegions`، ✓ لمن تعامل اليوم، «يحتاج غالبًا»، عدّاد زرت/بعت، فلتر من يحتاج). الجرد: سبب الفرق بشرائح، والجرد المطابق يحفظ `lastCountAt` بلا حركة.
- الإشعارات: `@capacitor/local-notifications` 7، القناة `gas-alerts-1` بصوت `gas_notify.wav` + قناة هادئة `gas-quiet`، أيقونة `ic_stat_gas` (`scripts/build-notif-icon.mjs` ← `native/res/drawable-*`). الأذونات في patch-android.sh: POST_NOTIFICATIONS, RECEIVE_BOOT_COMPLETED, WAKE_LOCK, SCHEDULE_EXACT_ALARM, USE_EXACT_ALARM, REQUEST_IGNORE_BATTERY_OPTIMIZATIONS. الإذن يُطلب أول تشغيل بعد الترحيب. بطاقة إرشاد البطارية/التشغيل التلقائي في شاشة الإشعارات (قائمة مكوّنات شاومي/أوبو/فيفو/هواوي/تكنو… في DroidPlugin).
- قرار: الملخص اليومي يُكتب نصه وقت الجدولة (اليوم بأرقامه، والأيام التالية «لا حركات») — صحيح لأن أي حركة تعيد الجدولة. الأسبوعية تُحسب بـ`compute(d,{now:السبت})`. العتبات (ممتلئ/قشر/دين معمل) تنبيه علوي داخل التطبيق لأن الكتابة تحدث والتطبيق ظاهر.
- `fmtNum` للسالب يبدأ بـ LRM (`\u200e-`) كي لا تنقلب الإشارة في RTL. `whenDay(ms)` للتواريخ القادمة (اليوم/غدًا/الخميس). `toast({onTap})`.

### المرحلة 3 — الصوت والطباعة والمشاركة والقفل والتحديث (2026-12-16)
- كل بنود المرحلة 3 في الوثيقة + البحث الشامل (10.0). قرار: كود أصلي خاص (لا إضافات community) للصوت والطباعة وجهات الاتصال لتجنب تعارض الإصدارات، والمكتبة الوحيدة المضافة `androidx.biometric:biometric:1.1.0` (يضيفها patch-android.sh).
- patch-android.sh: أذونات RECORD_AUDIO, READ/WRITE_CONTACTS, BLUETOOTH(:30), BLUETOOTH_ADMIN(:30), BLUETOOTH_CONNECT, REQUEST_INSTALL_PACKAGES (صيغة «اسم:maxSdk»)، و`<queries>` (واتساب، RecognitionService — بدونه لا يعمل SpeechRecognizer في أندرويد 11+، smsto، https)، و`build-info.json`. FileProvider موجود في قالب Capacitor (`${applicationId}.fileprovider`، cache-path).
- الوصل صورة لا نص ESC/POS: العربية تعمل في كل الطابعات. الصورة تُحوَّل لـraster في JS (مختبر في Node) والأصلي يرسل البايتات فقط.
- الصوت يملأ الحقل نفسه فتعمل المعاينة الحية كما في الكتابة؛ لا تسجيل بلا «تأكيد».
- القفل: البصمة/رمز الهاتف أولًا، والرمز الخاص احتياط (وزر البصمة في لوحته إن توفّرت). إخفاء المبالغ: `.amt` و`.amt-list` و`.amt-row` (تمويه text-shadow).
- التحديث لا يظهر ما دامت الإصدارات `test-N` (prerelease): `releases/latest` يتجاهلها. يعمل بعد إضافة `KEYSTORE_PASS`.
- CI: التشغيل 6 ← `test-6` (4.3MB)، والـAPK فيه الإضافات الأربع وbiometric والأذونات وqueries. خطوة P3-10 (الصوت) كانت متقلّبة في التشغيل الكامل: انتظر انتهاء الاستماع قبل النقرة التالية.
- `waNumber` صار `iqPhone` في util.js. `.btn-row > .btn` صار `min-width:0` (كان يتجاوز البطاقة).

### المرحلة 4 — التحديث وأنواع القناني والمخزن والتابلت وExcel (2026-12-16)
- طلب المستخدم: «المرحلة 4 + خيار تحديث التطبيق يبحث عن أحدث إصدار وينزله». أجاب «لا» على فهم الذكاء الاصطناعي ← لم يُبنَ. تخطّى سؤال النسخ السحابي ← لم يُبنَ (المجلد الخارجي و«إرسال النسخة» موجودان).
- التوقيع صار ثابتًا بلا سر (انظر قسم البناء) كي يعمل التحديث فعلًا؛ **لا تحذف مسودة `signing-key` أبدًا**.
- الأنواع: شاشة الأنواع (إضافة بمخزون افتتاحي وسعر وسعر تعبئة، افتراضي، أرشفة)، شرائح النوع في كل الشيتات حين >1 نوع، المحلّل يتعرف على اسم النوع («صناعية/صناعيات»)، الأسعار بشرائح النوع، الأمانة لكل نوع.
- المخزن (اختياري `useWarehouse`): مكان لكل حركة مخزون، شيت النقل، بطاقة السيارة/المخزن، والجرد على المكان والنوع.
- CI: التشغيل 7 أنشأ المفتاح في المسودة لكن فشل تحققه: في `gh release create file#x` النص بعد # **عنوان** لا اسم، فاسم الملف هو basename. صُحّح البحث (الاسم أو العنوان) مع إعادة محاولة لأن قائمة الإصدارات تتأخر ثواني.
- التشغيل 9 ← أول نسخة موقّعة بالمفتاح الثابت `build-9` (4.3MB، `releases/latest`، بصمة الشهادة SHA256 تبدأ 4A:75:99:D1). كل بناء بعده يُثبَّت فوقها.
- لم يُختبر إلا على جهاز: التنزيل والتثبيت الفعلي، كشف اختلاف التوقيع، `openUrl`.

### إصدار 10 — Supabase والصوت والرئيسية والأصوات (2026-12-16)
- طلب المستخدم: تجميل الكارد الأخضر ولصقه بالأعلى وحذف مستطيل «سجّل»، ضغط مطوّل على زر «سجّل» = تسجيل فوري، النص يبقى حتى التأكيد، زر تنزيل العربية بلا إنترنت، البيانات على Supabase ومتزامنة (مشروع جديد، «أنا + مساعدين»)، والأصوات من مستودعه taha.
- taha فيه 5 أصوات فقط؛ «الدين» و«إضافة شيء» بلا ملف ← صوت النجاح.
- **Supabase ينتظر المستخدم**: ينشئ المشروع، يشغّل `supabase/schema.sql` في SQL Editor، ويرسل الرابط + المفتاح العام (publishable) ← يوضعان في `config.js` (ليسا سرًا). حتى ذلك الحين يعمل التطبيق محليًا كما كان. `keepalive.yml` يتخطى ما دام config فارغًا.
- قرار: الجهاز يحتفظ بنسخة للعمل بلا إنترنت (طابور رفع) وتُمسح عند الخروج/الدخول؛ السحابة هي المصدر. الإعداد الأول من جهاز فيه بيانات يرفعها (خيار مفعّل افتراضيًا).
- لم يُختبر إلا على جهاز: سرعة المايك الحقيقية، تنزيل نموذج العربية والتعرف بلا إنترنت، إحساس الضغط المطوّل، Realtime مع Supabase الحقيقي.

