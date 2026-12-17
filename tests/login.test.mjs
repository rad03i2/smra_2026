import { test } from 'node:test';
import assert from 'node:assert/strict';

globalThis.window = {};
globalThis.document = { hidden: true, getElementById: () => null };
globalThis.location = { replace(path) { this.hash = path; } };
const S = await import('../www/js/store.js');
const M = await import('../www/js/model.js');
const SY = await import('../www/js/sync.js');
const { SUPABASE_URL, SUPABASE_KEY } = await import('../www/js/config.js');
const { ROUTES5, forms5 } = await import('../www/js/views5.js');
const state = {};
const ctx = { state: (k, init) => state[k] || (state[k] = init || {}), schedule() {} };
const calls = [], uploaded = [];
let deny = false, nonempty = false, offline = false;
const manager = { display: 'مدير', username: 'owner@example.org', role: 'manager', active: true, id: 'owner', ws: 'demo' };
const supervisor = { display: 'مشرف', username: 'staff', role: 'helper', active: true, id: 'worker', ws: 'demo' };
const json = value => ({ ok: true, text: async () => JSON.stringify(value) });

// جميع الطلبات محاكاة، لا تُرسل أي بيانات لمشروع التطبيق.
globalThis.fetch = async (url, args) => {
  assert.ok(url.startsWith(SUPABASE_URL + '/rest/v1/rpc/'));
  assert.equal(args.headers.apikey, SUPABASE_KEY);
  assert.equal(args.headers.Authorization, undefined);
  const action = url.split('/').pop(), body = JSON.parse(args.body);
  calls.push(action);
  if (action === 'login') {
    if (deny) return json({ error: 'bad credentials' });
    return json({ token: 'unit-test', user: body.p_username === manager.username ? manager : supervisor });
  }
  if (action === 'sync_pull') {
    if (offline) throw new TypeError('offline');
    return json(nonempty ? { n: 1, items: [{ kind: 'settings', data: { updatedAt: 1 } }] } : { n: 0, items: [] });
  }
  if (action === 'sync_push') { uploaded.push(...body.p_items); return json(body.p_items.length); }
  if (action === 'users_list') return json([manager, supervisor]);
  if (action === 'user_create') return json(supervisor);
  if (['heartbeat','logout','user_update'].includes(action)) return json(true);
  throw Error('unexpected action ' + action);
};

test('الدخول المباشر يعرض حقلين فقط ولا يتطلب طلبًا مسبقًا', async () => {
  await S.open();
  assert.match(SUPABASE_URL, /^https:\/\/[a-z0-9]{20}\.supabase\.co$/);
  assert.match(SUPABASE_KEY, /^sb_publishable_/);
  assert.ok(SY.gateRequired());
  const html = ROUTES5.login([], ctx).html;
  assert.equal((html.match(/<input /g) || []).length, 2);
  assert.match(html, /name="username"/);
  assert.match(html, /type="password"/);
  assert.doesNotMatch(html, /sb-link|sb-setup|local-continue|Supabase|sb_publishable/);
  assert.deepEqual(calls, []);
});

test('الدخول غير الناجح والمشرف وتعذر الاتصال واختلاف الدفتر لا تمسح بيانات الترقية', async () => {
  await S.setSettings({ onboarded: true, shopName: 'محل تجريبي' });
  await M.record({ kind: 'debt', amount: 3000 }, { newCustomer: { name: 'زبون تجريبي' } });
  const snapshot = JSON.stringify(S.snapshot().data);
  deny = true;
  await assert.rejects(SY.login(manager.username,'fixture'),/غير صحيحة/);
  deny = false;
  await assert.rejects(SY.login('staff','fixture'),/المدير/);
  nonempty = true;
  await assert.rejects(SY.login(manager.username,'fixture'),/تكرار الحركات/);
  nonempty = false;
  offline = true;
  await assert.rejects(SY.login(manager.username,'fixture'),/اتصال/);
  offline = false;
  assert.equal(JSON.stringify(S.snapshot().data), snapshot);
  assert.ok(SY.gateRequired());
  assert.equal(uploaded.length, 0);
});

test('أول دخول للمدير بالبريد ينقل السجلات مرة واحدة ويتيح إدارة المشرفين', async () => {
  await forms5['sb-login']({username:' OWNER@Example.org ',password:'fixture'}, null, ctx);
  assert.ok(SY.connected() && SY.isManager() && !SY.loading());
  assert.equal(location.hash, '#/');
  await new Promise(resolve => setTimeout(resolve, 120));
  assert.equal(S.all('movements').length, 1);
  assert.equal(S.all('customers').length, 1);
  assert.equal(S.pendingCount(), 0);
  await SY.syncNow();
  assert.deepEqual(uploaded.filter(x=>x.kind === 'movements').map(x=>x.data.amount), [3000]);
  assert.ok(uploaded.some(x=>x.kind==='settings' && x.data.shopName==='محل تجريبي'));
  await SY.loadTeam();
  assert.match(ROUTES5.account([],ctx).html,/إضافة مشرف/);
  await SY.createHelper({display:'مشرف',username:'staff',password:'fixture'});
  assert.equal(calls.filter(k=>k==='user_create').length,1);
});

test('تغيير كلمة المرور ثم العودة بنفس حساب المدير يحافظ على النسخة ويمنع خلط الحسابات', async () => {
  await SY.updateUser(manager.id,{password:'changed-fixture'});
  assert.ok(SY.gateRequired());
  await assert.rejects(SY.login('staff','fixture'), /الحساب السابق/);
  await SY.login(manager.username,'changed-fixture');
  assert.equal(S.all('movements').length,1);
  assert.equal(uploaded.filter(x=>x.kind==='movements').length,1);
  await M.record({kind:'debt',amount:2000,customerId:S.all('customers')[0].id});
  await assert.rejects(SY.logout(), /المعلّقة/);
  await SY.syncNow();
  await SY.logout();
  assert.ok(SY.gateRequired());
});

test('جهاز المشرف لا يعرض إدارة الفريق ولا ينفذ طلبات إنشاء الحسابات', async () => {
  await SY.login('staff','fixture');
  assert.equal(SY.isManager(),false);
  assert.doesNotMatch(ROUTES5.account([],ctx).html,/sb-team-new/);
  await assert.rejects(SY.createHelper({}),/للمدير/);
  assert.equal(calls.filter(k=>k==='user_create').length,1);
});

test('الدخول من جهاز جديد يفتح الرئيسية قبل انتظار الشبكة ويحجب الأرصدة حتى اكتمال السحب', async () => {
  await SY.logout();
  const original = globalThis.fetch;
  let unblock, beginPull;
  const entered = new Promise(resolve => { beginPull = resolve; });
  const pending = new Promise(resolve => { unblock = resolve; });
  globalThis.fetch = async (url, opts) => {
    if (url.endsWith('/sync_pull')) {
      beginPull();
      await pending;
    }
    return original(url,opts);
  };
  try {
    await forms5['sb-login']({username:manager.username,password:'fixture'}, null, ctx);
    assert.equal(location.hash,'#/');
    assert.ok(SY.connected() && SY.loading());
    const loading=ROUTES5['cloud-wait']([],ctx);
    assert.equal(loading.title,'وكيل الغاز');
    assert.equal(loading.bare,undefined);
    assert.match(loading.html,/بانتظار البيانات/);
    assert.doesNotMatch(loading.html,/الإعداد|welcome/);
    await entered;
    assert.equal(SY.loading(),true);
    unblock();
    for(let i=0;i<50 && SY.loading();i++) await new Promise(r=>setTimeout(r,5));
    assert.equal(SY.loading(),false);
    for(let i=0;i<50 && SY.status().busy;i++) await new Promise(r=>setTimeout(r,5));
    await SY.logout();
  } finally {unblock();globalThis.fetch=original;}
});
