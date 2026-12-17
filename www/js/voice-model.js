// متابعة نموذج العربية. قد يرسل أندرويد النجاح فورًا أو يجدول التنزيل دون أي نِسَب.
export function createVoiceModel(voice, redraw) {
  const state = { info: null, busy: false, download: null };
  let visible = false, timer = 0, changedAt = 0, revision = 0, target = null;

  function update() {
    clearTimeout(timer);
    if (!visible) return;
    const dl = state.download;
    if (dl && dl.state !== 'error') {
      if (Date.now() - changedAt >= 45000) dl.slow = true;
      if (!state.busy) timer = setTimeout(refresh, dl.slow ? 15000 : 3000);
    }
    redraw();
  }

  function setDownload(dl) {
    state.download = dl;
    changedAt = Date.now();
  }

  async function refresh() {
    if (state.busy) return;
    state.busy = true;
    const check = revision;
    const info = await voice.langStatus(target && target.model);
    state.busy = false;
    // لا نسمح لفحص قديم باستبدال نتيجة نجاح أو محاولة أحدث.
    if (check === revision) {
      state.info = info;
      if (info.state === 'installed') {
        setDownload(null);
        target = null;
      } else if (info.state === 'pending') {
        if (!state.download) {
          target = info;
          setDownload({ state: 'scheduled' });
        } else if (state.download.state === 'waiting') {
          state.download.state = 'scheduled';
        }
      }
    }
    update();
  }

  voice.onDownload((event) => {
    if (!target) return;
    if (event.state === 'done') {
      revision++;
      state.info = Object.assign({}, target, { state: 'installed', lang: target.model, offline: true });
      target = null;
      setDownload(null);
    } else if (event.state === 'progress') {
      const pct = Math.min(100, Number(event.progress));
      if (!(pct > (state.download.progress || 0))) return;
      setDownload({ state: 'progress', progress: pct });
    } else if (event.state === 'error') {
      setDownload({ state: 'error', code: event.code });
    } else if (event.state === 'scheduled' || event.state === 'waiting') {
      setDownload({ state: event.state });
    } else return;
    update();
  });

  async function download() {
    const dl = state.download;
    if (dl && !dl.slow && dl.state !== 'error') return;
    const requested = target || state.info;
    if (!requested || !requested.model) return;
    const attempt = ++revision;
    target = requested;
    setDownload({ state: 'waiting' });
    update();
    try {
      const r = await voice.downloadLang(target.model, target.onDevice);
      // قد تصل أحداث قبل رجوع Promise. لا نعيد التقدّم إلى الصفر.
      if (attempt !== revision || r.started) return;
      if (r.via === 'settings') {
        target = null;
        setDownload(null);
      } else setDownload({ state: 'error' });
    } catch (e) {
      if (attempt !== revision) return;
      setDownload({ state: 'error' });
    }
    update();
  }

  function show(on) {
    if (on === visible) return;
    visible = on;
    if (visible) refresh();
    else clearTimeout(timer);
  }

  return { state, show, refresh, download };
}
