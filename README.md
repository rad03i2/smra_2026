# وكيل الغاز

تطبيق أندرويد لمتجول/وكيل بيع قناني الغاز في العراق: الزبائن والديون، البيع بعدد القناني، المخزون (ممتلئ/قشر/عند المعمل/أمانة)، المعامل، والتقارير — يعمل بلا إنترنت، وتسجيل أي حركة بجملة واحدة من شريط «سجّل».

- **التقنية:** Capacitor 7 + HTML/CSS/JS بلا bundler. التخزين IndexedDB على الهاتف.
- **التنزيل:** آخر نسخة في [Releases](../../releases/latest) (ملف `gas-agent.apk`).
- **التطوير:** `npm ci` ثم `npm run serve` (المتصفح على http://localhost:8765) — الاختبارات: `npm test` و`npm run e2e`.
- **الحالة:** المرحلة 0 (الأساس). تفاصيل القرارات في [CLAUDE.md](CLAUDE.md).

الرخص: أيقونات Tabler (MIT) وMaterial Symbols (Apache-2.0)، خط Cairo (OFL 1.1) — انظر `www/icons/LICENSES.md` و`www/fonts/LICENSES.md`.
