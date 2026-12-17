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
let deny = false, offline = false;
const cloud = new Map();
const seed = { kind: "customers", id:"real-c", data:{id:"real-c",name:"زبون السحابة",updatedAt:1,createdAt:1} };
const movement = {kind:"movements",id:"real-m",data:{id:"real-m",kind:"debt",customerId:"real-c",amount:5000,at:1,createdAt:1,updatedAt:1}};
cloud.set("customers:real-c",seed); cloud.set("movements:real-m",movement);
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
    return json({ n: cloud.size, items: Array.from(cloud.values()) });
  }
  if (action === 'sync_push') { uploaded.push(...body.p_items); body.p_items.forEach(x=>cloud.set(x.kind+':'+x.id,x)); return json(body.p_items.length); }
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

test('البيانات التجريبية تبقى ما لم يوافق المستخدم ولا ترفع أبدًا', async () => {
  await S.setSettings({ onboarded: true, shopName: 'محل تجريبي' });
  await M.record({ kind: 'debt', amount: 3000 }, { newCustomer: { name: 'زبون تجريبي' } });
  const snapshot = JSON.stringify(S.snapshot().data);
  deny = true;
  await assert.rejects(SY.login(manager.username,'fixture'),/غير صحيحة/);
  deny = false;
  await assert.rejects(SY.login('staff','fixture'),/بيانات قديمة/);
  await assert.rejects(SY.login(manager.username,'fixture',{confirmLegacy:async()=>false}),/بيانات قديمة/);
  assert.equal(JSON.stringify(S.snapshot().data), snapshot);
  assert.ok(SY.gateRequired());
  assert.equal(uploaded.length, 0);
});

test('أول دخول للمدير يعتمد السحابة فقط ويتيح إدارة المشرفين', async () => {
  await SY.login(' OWNER@Example.org ','fixture',{confirmLegacy:async()=>true});
  assert.ok(SY.connected() && SY.isManager() && !SY.loading());
  assert.equal(S.all('movements').length, 1);
  assert.equal(S.all('customers')[0].name, 'زبون السحابة');
  assert.equal(S.all('movements')[0].amount,5000);
  assert.equal(S.pendingCount(), 0);
  assert.ok(!uploaded.some(x=>x.kind==='movements'||x.kind==='customers'||(x.kind==='settings' && x.data.shopName==='محل تجريبي')));
  await SY.loadTeam();
  assert.match(ROUTES5.account([],ctx).html,/إضافة مشرف/);
  await SY.createHelper({display:'مشرف',username:'staff',password:'fixture'});
  assert.equal(calls.filter(k=>k==='user_create').length,1);
});

test('التغييرات المعلقة تخص الحساب السابق فقط ولا تضيع عند انقطاع الإنترنت', async () => {
  await M.record({kind:'debt',amount:2000,customerId:'real-c'});
  await assert.rejects(SY.logout(), /المعلّقة/);
  // محاكاة انتهاء جلسة المحفوظة عند وجود عمل دون اتصال
  await S.pauseSync();
  assert.ok(SY.gateRequired());
  await assert.rejects(SY.login('staff','fixture'), /الحساب السابق/);
  await SY.login(manager.username,'fixture');
  assert.equal(S.all('movements').length,2);
  assert.deepEqual(uploaded.filter(x=>x.kind==='movements').map(x=>x.data.amount), [2000]);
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
    assert.match(loading.html,/sync-skeleton/);
    assert.doesNotMatch(loading.html,/جارٍ|بانتظار البيانات/);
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
