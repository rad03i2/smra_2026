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
- أنواع الحركات: sale, sale_noempty, empty_return, payment, debt, credit, refund, fac_send, fac_recv, fac_swap, fac_pay, fac_debt, purchase, adjust, damage, expense, cash_in, cash_out. `opening:true` = رصيد افتتاحي يؤثر على B/H/FB دون المخزون والنقد.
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
- **التوقيع الثابت بسر واحد**: صاحب المستودع يضيف السر `KEYSTORE_PASS` (كلمة يختارها، 12+ حرفًا). أول بناء يولّد المفتاح ويحفظه **مشفّرًا** في إصدار مسودة خاص `signing-key` (ملف `release.keystore.enc`)، وكل بناء لاحق يفكّه ويوقّع به. لا يمرّ أي مفتاح عبر المحادثة. يدعم أيضًا `KEYSTORE_B64`+`KEYSTORE_PASS` (طريقة الوثيقة). بلا أسرار: مفتاح مؤقت ← وسم `test-N` (prerelease) لا يمكن التحديث فوقه.
- النسخ الموقّعة: وسم `build-<run_number>`، ملف `gas-agent.apk`، `versionCode`=`versionName`=رقم التشغيل. المستودع عام فالتحديث داخل التطبيق (المرحلة 3) يقرأ `releases/latest` منه مباشرة.
- لا تحذف مسودة `signing-key` ولا تغيّر `KEYSTORE_PASS`، وإلا انكسر التحديث فوق النسخ المثبّتة.

## الاختبار
- `npm test` ← `tests/words.test.mjs` (amountWords 39 قيمة + الأرقام + التطبيع)، `tests/syntax.test.mjs`، `tests/css.test.mjs`.
- `npm run e2e` ← `tests/e2e/run.mjs` (Playwright، خادم داخلي، 390×844 DSF2 + تابلت 600 و1280): الثيم يبقى بعد التحميل، حجم الخط، حفظ الفلتر/البحث عند الرجوع، زر الرجوع، شيت «سجّل»، data-money بالهندي، المُدرِج، IndexedDB + التراجع + البقاء بعد التحميل، مرآة WAL، WebView بلا roundRect. اللقطات في `tests/e2e/shots/` (أو `SHOTS_DIR`).
- ما لا يُختبر إلا على جهاز: الإشعارات وصوت القناة، الصوت، الطباعة، واتساب، جهات الاتصال، البصمة، الاهتزاز، زر الرجوع الأصلي، شاشة البداية، ألوان أشرطة النظام، التحديث فوق نسخة سابقة.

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
