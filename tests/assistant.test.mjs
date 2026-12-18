import { test } from 'node:test';
import assert from 'node:assert/strict';
import { compute } from '../www/js/calc.js';
import { createAssistant, parsePeriod } from '../www/js/assistant-core.js';
const date=(d)=>new Date(2026,11,d,12).getTime();
const now=date(18);
const customers=[{id:'r',name:'رضوان عبد الهادي'},{id:'a',name:'أحمد محمود'},{id:'b',name:'أحمد علي'},{id:'c',name:'حسين',aliases:['أبو محمد']},{id:'w',name:'زبون عابر',walkIn:true}];
const factories=[{id:'f',name:'معمل بغداد'}];
const movements=[
 {id:'os',kind:'debt',opening:true,at:date(1),customerId:'r',amount:5000},
 {id:'s1',kind:'sale',at:date(15),customerId:'r',full:3,empty:2,amount:30000,discount:1000,paid:10000,unitCost:4000},
 {id:'p1',kind:'payment',at:date(16),customerId:'r',amount:3000},
 {id:'s2',kind:'sale_noempty',at:date(17),customerId:'r',full:2,amount:22000,paid:2000,unitCost:4000},
 {id:'s3',kind:'sale',at:date(18),customerId:'a',full:1,empty:1,amount:10000,paid:10000,unitCost:4000},
 {id:'cr',kind:'credit',at:date(18),customerId:'c',amount:8000},
 {id:'ex',kind:'expense',at:date(18),amount:1000},
 {id:'fd',kind:'fac_debt',at:date(15),factoryId:'f',amount:20000},
 {id:'fs',kind:'fac_send',at:date(16),factoryId:'f',empty:3},
 {id:'del',kind:'sale',at:date(18),customerId:'r',full:100,amount:999000,deleted:true},
 {id:'orph',kind:'sale',at:date(18),customerId:'gone',full:18,amount:180000,paid:100000}
];
const settings={stockOpening:{full:25,empty:4}};
const x=compute({customers,factories,movements,settings},{now});
const data={now,x,customers,factories,notes:[{text:'اتصل بأحمد',customerId:'a',remindAt:date(17)}],priceOf:()=>10000};
const expect=(r,v)=>assert.match(r.text,v);
test('رصيد الزبون الحقيقي، الأمانة، الدائن، الاسم المستعار',()=>{
 const ask=createAssistant();
 expect(ask('شقد باقي على رضوان عبد الهادي',data),/41,000/);
 expect(ask('شكد عند رضوان أمانة',data),/3 قنينة/);
 expect(ask('شكد يطلبني أبو محمد',data),/إله علينا 8,000/);
 expect(ask('حساب رضوان عبد الهادي',data),/41,000/);
});
test('المبيعات والتسديد حسب التاريخ مع إهمال المحذوف والافتتاحي',()=>{
 const ask=createAssistant();
 expect(ask('يوم 15/12/2026 كم أخذ رضوان',data),/3 قنينة.*15\/12\/2026/);
 expect(ask('شكد اخذ رضوان البارحة',data),/2 قنينة.*البارحة/);
 expect(ask('شكد اخذ رضوان يوم خمستعش شهر اثنعش',data),/3 قنينة/);
 expect(ask('شكد اخذ رضوان يوم 15',data),/حدد|حدّد|تاريخ/);
 expect(ask('شكد دفع رضوان هذا الشهر',data),/15,000/);
 expect(ask('شكد أخذ رضوان من البداية',data),/5 قنينة/);
 expect(ask('شكد بعت اليوم',data),/1 قنينة/);
 expect(ask('كم قيمة مبيعات اليوم',data),/10,000/);
 expect(ask('شكد ربحي هذا الشهر',data),/36,000/);
 expect(ask('شكد مصاريف اليوم',data),/1,000/);
});
test('سياق الاسم والعملية والفترة، لا يرث الاسم حين يُذكر مجهول',()=>{
 const ask=createAssistant();
 let r=ask('شكد باقي على رضوان',data);
 r=ask('زين شوكت آخر مرة أخذ',data,r.context);
 expect(r,/17\/12\/2026.*2 قنينة/);
 r=ask('وشكد دفع',data,r.context);expect(r,/2,000/);
 r=ask('شكد دفع البارحة',data,r.context);expect(r,/2,000.*البارحة/);
 expect(ask('شكد باقي على محمد المجهول',data,r.context),/ما لكيت/);
 expect(ask('شكد باقي على رضوان عبد المجيد',data,r.context),/ما لكيت/);
});
test('تشابه الأسماء لا يعطي جوابًا حتى تحديد الزبون',()=>{
 const ask=createAssistant();
 const r=ask('شكد باقي على أحمد',data);
 assert.equal(r.choices.length,2); assert.doesNotMatch(r.text,/دينار/);
 expect(ask('الثاني',data,r.context),/أحمد علي/);
 expect(ask('',data,r.context,'a'),/أحمد محمود/);
});
test('المخزون والمعمل والديون والحسابات العامة',()=>{
 const ask=createAssistant();
 expect(ask('شكد عندي ممتلئ بالمخزون',data),/19 قنينة ممتلئة/);
 expect(ask('شكد يطلبوني المعامل',data),/20,000/);
 expect(ask('شكد قشر عند معمل بغداد',data),/3 قنينة/);
 expect(ask('منو أكثر زبون عليه دين',data),/رضوان.*41,000/);
 expect(ask('شكد مجموع ديون الزبائن',data),/41,000/);
 expect(ask('شنو التذكيرات',data),/1 تذكير/);
 expect(ask('شكد سعر القنينة',data),/10,000/);
});
test('التواريخ: العراقي والدولي والتاريخ الخاطئ والأسبوع والسنة',()=>{
 assert.equal(parsePeriod('يوم ١٥/١٢/٢٠٢٦',now).from,'2026-12-15');
 assert.equal(parsePeriod('15 كانون الأول',now).from,'2026-12-15');
 assert.equal(parsePeriod('يوم 15 شهر 12',now).from,'2026-12-15');
 assert.equal(parsePeriod('الخميس',now).from,'2026-12-17');
 assert.equal(parsePeriod('هذا الشهر',now).from,'2026-12-01');
 assert.equal(parsePeriod('الأسبوع الماضي',now).to,'2026-12-11');
 assert.equal(parsePeriod('من 15/12/2026 إلى 17/12/2026',now).to,'2026-12-17');
 assert.ok(parsePeriod('31/2/2026',now).error);
});
test('الطلبات غير المعروفة، أوامر الكتابة والتكاليف الناقصة',()=>{
 const ask=createAssistant();
 expect(ask('سجل 5000 على رضوان',data),/زر سجّل/);
 expect(ask('ما هي عاصمة العراق',data),/اسألني/);
 expect(ask('شكد أخذ جميل يوم 31/2/2026',data),/التاريخ غير صحيح/);
 const xx=compute({customers,factories,movements:[{id:'s',kind:'sale',customerId:'r',at:now,full:1,amount:10000}],settings},{now});
 expect(ask('شكد ربحي اليوم',{...data,x:xx}),/الربح مو دقيق/);
});
test('استعلام متكرر سريع مع فهرس 5000 زبون و50000 حركة',()=>{
 const many=Array.from({length:5000},(_,j)=>({id:'z'+j,name:'زبون اختبار '+j}));
 const mv=Array.from({length:50000},(_,j)=>({id:'t'+j,customerId:'z'+(j%5000),at:date(18),kind:'debt',amount:1}));
 const ix=compute({customers:many,movements:mv,settings},{now});
 const ask=createAssistant(), d={now,customers:many,factories:[],x:ix};
 // warm index; exact full names match the same customer independent of position
 expect(ask('شكد باقي على زبون اختبار 4999',d),/10 دينار/);
 const begin=performance.now();
 for(let i=0;i<100;i++)expect(ask('شكد باقي على زبون اختبار 4999',d),/10 دينار/);
 assert.ok(performance.now()-begin<250,'100 warm balance questions should take under 250ms on test host');
});

test('النطق أوضح مع عدد القناني دون تغيير القيمة المعروضة أو الدفتر',()=>{
 const ask=createAssistant();
 const answer=ask('شكد اخذ رضوان يوم 15/12/2026',data);
 assert.match(answer.text,/3 قنينة/);
 assert.match(answer.speech,/ثلاث قَناني/);
 const balance=ask('شكد باقي على رضوان',data);
 assert.match(balance.text,/41,000 دينار/);
 assert.match(balance.speech,/ألف/);
 assert.match(balance.speech,/عَلَيه/);
});
