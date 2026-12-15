// يبني أصوات التطبيق من حزمة @fastmotion/sfx (تسجيلات حقيقية بترخيص CC0 من SFX Kit by Wyzowl).
// الصيغة الموحدة (القسم 14.1): WAV 44100Hz 16-bit mono، قصّ الصمت من الطرفين، القمة −1 dBFS،
// المدة < 1 ثانية (الإشعار ≤ 2 ثانية). يحتاج ffmpeg. التشغيل: npm run sounds
import { execFileSync, spawnSync } from 'node:child_process';
import { mkdirSync, writeFileSync, existsSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const src = join(root, 'node_modules/@fastmotion/sfx/sounds');
const out = join(root, 'www/sounds');

// الملف ← [المصدر، أقصى مدة بالثواني، وصف]
const MAP = {
  tap:      ['interface/click-tap-soft', 0.25, 'نقرة ناعمة'],
  sale:     ['foley/foley-glass-touch', 0.9, 'كلينك زجاجي'],
  cash:     ['money/money-register', 0.95, 'آلة نقد'],
  debt:     ['notifications/notification-message-out-soft', 0.8, 'نغمة هادئة منخفضة'],
  empty:    ['mechanical/mechanical-latch-light', 0.6, 'طرقة معدنية خفيفة'],
  factory:  ['notifications/notification-success-pluck', 0.9, 'تأكيد صاعد'],
  undo:     ['reverse-whooshes/reverse-whoosh-short-soft', 0.7, 'ووش عكسي'],
  error:    ['notifications/notification-error-soft', 0.9, 'نغمتان هابطتان'],
  success:  ['notifications/notification-success-chime', 0.95, 'نغمتان صاعدتان'],
  alert:    ['notifications/notification-alert-clear', 0.9, 'جرس قصير'],
  notify:   ['everyday-props/props-shop-bell', 1.9, 'جرس المحل (إشعار النظام)'],
  mic_on:   ['interface/click-toggle-on-soft', 0.4, 'نقرة تشغيل'],
  mic_off:  ['interface/click-toggle-off-soft', 0.4, 'نقرة إيقاف'],
};

function ff(args) {
  return execFileSync('ffmpeg', ['-hide_banner', '-nostdin', '-y'].concat(args), { stdio: ['ignore', 'pipe', 'pipe'] }).toString();
}
function maxVolume(file) {
  // volumedetect يكتب نتيجته في stderr
  const r = spawnSync('ffmpeg', ['-hide_banner', '-nostdin', '-i', file, '-af', 'volumedetect', '-f', 'null', '-'], { encoding: 'utf8' });
  const m = /max_volume:\s*(-?[\d.]+) dB/.exec(r.stderr || '');
  if (!m) throw new Error('volumedetect failed for ' + file);
  return parseFloat(m[1]);
}
function duration(file) {
  return parseFloat(execFileSync('ffprobe', ['-v', 'error', '-show_entries', 'format=duration', '-of', 'csv=p=0', file]).toString());
}

mkdirSync(out, { recursive: true });
const tmp = join(root, 'node_modules/.cache/gas-sounds');
mkdirSync(tmp, { recursive: true });
const rows = [];
for (const name of Object.keys(MAP)) {
  const [rel, maxDur, desc] = MAP[name];
  const input = join(src, rel + '.flac');
  if (!existsSync(input)) throw new Error('missing ' + input);
  const stage = join(tmp, name + '.wav');
  // 1) قصّ الصمت من الطرفين (عكس ثم قصّ ثم عكس) + تحويل للصيغة + حد المدة مع تلاشٍ قصير
  const fadeAt = Math.max(0, maxDur - 0.06).toFixed(3);
  ff(['-i', input, '-af',
    'silenceremove=start_periods=1:start_threshold=-50dB:start_silence=0.005,areverse,' +
    'silenceremove=start_periods=1:start_threshold=-55dB:start_silence=0.02,areverse,' +
    `atrim=0:${maxDur},afade=t=out:st=${fadeAt}:d=0.06`,
    '-ac', '1', '-ar', '44100', '-sample_fmt', 's16', stage]);
  // 2) تطبيع القمة إلى −1 dBFS
  const peak = maxVolume(stage);
  const gain = (-1 - peak).toFixed(2);
  const dest = join(out, name + '.wav');
  ff(['-i', stage, '-af', `volume=${gain}dB`, '-ac', '1', '-ar', '44100', '-sample_fmt', 's16', '-map_metadata', '-1', '-bitexact', dest]);
  const d = duration(dest);
  rows.push(`| \`${name}.wav\` | ${desc} | \`${rel}.flac\` | ${d.toFixed(2)}s |`);
  console.log(name.padEnd(8), d.toFixed(2) + 's', 'peak', peak, '→ gain', gain);
}

writeFileSync(join(out, 'LICENSES.md'), `# تراخيص الأصوات

كل الأصوات هنا تسجيلات حقيقية من **SFX Kit by Wyzowl** (https://github.com/wyzowl/sfx-kit)
عبر حزمة npm \`@fastmotion/sfx@0.7.0\`، بترخيص **CC0 1.0 Universal** (ملك عام، بلا شرط نسب).
نص الترخيص: \`node_modules/@fastmotion/sfx/LICENSE-SOUNDS\` و https://creativecommons.org/publicdomain/zero/1.0/

حُوّلت بـ \`scripts/build-sounds.mjs\` (ffmpeg): WAV 44100Hz 16-bit mono، قصّ الصمت، القمة −1 dBFS.

| الملف | الطابع | المصدر | المدة |
|---|---|---|---|
${rows.join('\n')}
`);
console.log('ok →', out);
