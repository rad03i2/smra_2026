// فحص سريع دون فرز الحركات أو حساب التقارير. يشترك مع المحرك في أثر كل حركة.
// الديون الدائنة تُعرض كـ«له علينا» ولا تُعامل كدين سالب.
import { effect } from './calc.js';

const num = v => v == null || !isFinite(v) ? 0 : Math.round(+v);
const loc = v => v === 'wh' ? 'wh' : 'car';
const bucket = (map,k) => map[k] || (map[k] = {F:0,E:0,AF:0,H:0,B:0,FB:0});
function totals(data) {
  const settings=data.settings || {}, opening=settings.stockOpening || {};
  const cust=Object.create(null), fac=Object.create(null), types=Object.create(null);
  const t={F:num(opening.full),E:num(opening.empty),AF:0,H:0,cust,fac,types};
  const def=settings.defaultTypeId || ((data.cylTypes || []).find(r=>!r.deleted)||{}).id || '';
  const type=id => types[id] || (types[id]={car:{F:0,E:0},wh:{F:0,E:0}});
  const start=type(settings.stockOpeningType || def).car;
  start.F += t.F; start.E += t.E;
  for (const c of data.customers||[]) if(!c.deleted) bucket(cust,c.id);
  for (const f of data.factories||[]) if(!f.deleted) bucket(fac,f.id);
  for (const m of data.movements||[]) {
    if (m.deleted || (m.customerId && !cust[m.customerId]) || (m.factoryId && !fac[m.factoryId])) continue;
    const x=effect(m), ty=type(m.typeId||def);
    for (const k of ['F','E','AF','H']) t[k]+=x[k];
    if (m.kind==='transfer') {
      const from=loc(m.from), to=m.to?loc(m.to):(from==='car'?'wh':'car');
      ty[from].F-=num(m.full); ty[from].E-=num(m.empty);
      ty[to].F+=num(m.full); ty[to].E+=num(m.empty);
    } else {
      ty[loc(m.loc)].F+=x.F; ty[loc(m.loc)].E+=x.E;
    }
    if(m.customerId) { cust[m.customerId].B+=x.B; cust[m.customerId].H+=x.H; }
    if(m.factoryId) { fac[m.factoryId].FB+=x.FB; fac[m.factoryId].AF+=x.AF; }
  }
  return t;
}
export function validateLedger(before, after, ops) {
  const prev=totals(before), next=totals(after);
  function stock(a,b,label) {
    if(b < Math.min(0,a)) throw new Error('العدد غير متاح — '+label+' المتوفر '+Math.max(0,a));
  }
  ['F','E','AF','H'].forEach((k,i)=>stock(prev[k],next[k],['الممتلئ','القشر','عند المعمل','الأمانة'][i]));
  for(const id of Object.keys(next.cust)) stock((prev.cust[id]||{}).H||0,next.cust[id].H,'أمانة الزبون');
  for(const id of Object.keys(next.fac)) stock((prev.fac[id]||{}).AF||0,next.fac[id].AF,'قشر المعمل');
  for(const id of Object.keys(next.types)) {
    const a=prev.types[id]||{car:{F:0,E:0},wh:{F:0,E:0}};
    for(const l of ['car','wh']) for(const k of ['F','E']) stock(a[l][k],next.types[id][l][k],k==='F'?'الممتلئ في الموقع':'القشر في الموقع');
  }
  for(const op of ops) {
    const m=op.rec;
    if(op.table!=='movements'||m.deleted) continue;
    for(const k of ['full','empty','amount','paid','discount']) {
      if(m[k]<0 && !(m.kind==='adjust'&&(k==='full'||k==='empty'))) throw new Error('أدخل مبلغًا أو عددًا غير سالب');
    }
    if(m.kind==='payment'&&m.customerId) {
      const a=(prev.cust[m.customerId]||{}).B||0,b=(next.cust[m.customerId]||{}).B||0;
      if(b<Math.min(0,a)) throw new Error('مبلغ التسديد أكبر من الدين المستحق. استخدم «له علينا» للرصيد الدائن.');
    }
    if(m.kind==='fac_pay'&&m.factoryId) {
      const a=(prev.fac[m.factoryId]||{}).FB||0,b=(next.fac[m.factoryId]||{}).FB||0;
      if(b<Math.min(0,a)) throw new Error('مبلغ التسديد أكبر من دين المعمل المستحق.');
    }
    if(m.kind==='refund'&&m.customerId) {
      const a=(prev.cust[m.customerId]||{}).B||0,b=(next.cust[m.customerId]||{}).B||0;
      if(b>Math.max(0,a)) throw new Error('مبلغ الإرجاع أكبر من رصيد الزبون الدائن.');
    }
  }
}
