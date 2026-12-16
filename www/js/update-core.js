// منطق التحديث النقي (يُختبر في Node): قراءة آخر إصدار من GitHub ومقارنته بالرقم الحالي (القسم 19.3).
export const REPO = 'rad03i2/smra_2026';
export const LATEST_URL = `https://api.github.com/repos/${REPO}/releases/latest`;
export const CHECK_EVERY = 6 * 3600 * 1000;

/** «build-42» ← 42، وإلا 0 (الوسوم test-N تجريبية ولا تُعرض كتحديث) */
export function parseBuild(tag) {
  const m = /^build-(\d+)$/.exec(String(tag || '').trim());
  return m ? +m[1] : 0;
}

/** رد releases/latest ← { n, url, size, name, notes, at } أو null */
export function pickRelease(rel) {
  if (!rel || rel.draft || rel.prerelease) return null;
  const n = parseBuild(rel.tag_name);
  if (!n) return null;
  const a = (rel.assets || []).find((x) => x && x.name === 'gas-agent.apk') || (rel.assets || []).find((x) => x && /\.apk$/i.test(x.name || ''));
  if (!a) return null;
  return { n, url: a.browser_download_url, size: a.size || 0, name: a.name, notes: String(rel.body || ''), at: Date.parse(rel.published_at || '') || 0 };
}

/** هل يُعرض التحديث؟ current = رقم البناء المثبّت */
export function isNewer(rel, current) {
  return !!(rel && rel.n > (+current || 0));
}

export function fmtSize(bytes) {
  if (!bytes) return '';
  return bytes >= 1048576 ? (bytes / 1048576).toFixed(1) + ' م.ب' : Math.max(1, Math.round(bytes / 1024)) + ' ك.ب';
}

/** fetch بمهلة ومحاولات (المهلة 15ث و3 محاولات — درس المولدة) */
export async function fetchJson(url, opts) {
  opts = opts || {};
  const tries = opts.tries || 3;
  const timeout = opts.timeout || 15000;
  const f = opts.fetch || fetch;
  let last = null;
  for (let i = 0; i < tries; i++) {
    const ac = typeof AbortController !== 'undefined' ? new AbortController() : null;
    let timer = 0;
    try {
      const res = await Promise.race([
        f(url, { headers: { Accept: 'application/vnd.github+json' }, signal: ac ? ac.signal : undefined, cache: 'no-store' }),
        new Promise((_, rej) => { timer = setTimeout(() => { if (ac) ac.abort(); rej(new Error('انتهت المهلة')); }, timeout); }),
      ]);
      clearTimeout(timer);
      if (res.status === 404) return null; // لا إصدار منشور بعد
      if (!res.ok) throw new Error('HTTP ' + res.status);
      return await res.json();
    } catch (e) {
      clearTimeout(timer);
      last = e;
      if (i < tries - 1) await new Promise((r) => setTimeout(r, opts.backoff == null ? 1000 * (i + 1) : opts.backoff));
    }
  }
  throw last || new Error('تعذّر الاتصال');
}
