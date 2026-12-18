// مساعد الاستعلام المحلي فقط. لا DOM ولا تخزين ولا شبكة ولا أوامر كتابة.
// يستعمل مخرجات محرك الدفتر نفسه، والأرقام لا تُولَّد أو تُخمَّن.
import { normAr, toLatin, dayKey, fmtDay, fmtNum, amountWords, numberWords, WEEKDAYS } from './util.js';
import { wordsToNumber, tokenize } from './parser.js';
import { isSale, sumDays } from './calc.js';
import { describe } from './kinds.js';

const has=(s,re)=>re.test(s);
const money=n=>fmtNum(Math.abs(n))+' دينار';
const num=n=>fmtNum(Math.max(0,n||0));
const dnum=n=>Number.isFinite(+n)?Math.round(+n):0;
const monthNames=['كانون الثاني','شباط','اذار','نيسان','ايار','حزيران','تموز','اب','ايلول','تشرين الاول','تشرين الثاني','كانون الاول'];
const monthOther=['يناير','فبراير','مارس','ابريل','مايو','يونيو','يوليو','اغسطس','سبتمبر','اكتوبر','نوفمبر','ديسمبر'];
const weekNames=WEEKDAYS.map(normAr);
function clean(s) { return normAr(String(s||'').replace(/على(?=\s|$)/g,'ala').replace(/عبدال(?=[\u0600-\u06ff])/g,'عبد ال')).replace(/گ/g,'ق').replace(/چ/g,'ج'); }
const dateLabel=k=>fmtDay(k,true);
const dateOf=(y,m,d)=>{ if(y<1900||y>2200||m<1||m>12||d<1||d>31)return null;const t=new Date(y,m-1,d);return t.getMonth()===m-1&&t.getDate()===d?dayKey(t.getTime()):null; };
const shift=(t,n)=>{const d=new Date(t);d.setDate(d.getDate()+n);return d;};
const one=k=>k?{from:k,to:k,label:'يوم '+dateLabel(k)}:{error:'التاريخ غير صحيح. حدّد اليوم والشهر والسنة.'};
function period(from,to,label){return {from,to,label};}
function parseSingle(raw, now) {
  const s=clean(raw), d=new Date(now), y=d.getFullYear(), m=d.getMonth()+1, today=dayKey(now);
  const latin=toLatin(raw);
  const iso=latin.match(/\b(\d{4})[-/]([0-9]{1,2})[-/]([0-9]{1,2})\b/);
  if(iso)return one(dateOf(+iso[1],+iso[2],+iso[3]));
  const numeric=latin.match(/\b(\d{1,2})[/-](\d{1,2})(?:[/-](\d{4}))?\b/);
  if(numeric)return one(dateOf(numeric[3]?+numeric[3]:y,+numeric[2],+numeric[1]));
  const explicit=s.match(/(?:^| )يوم (\d{1,2}) (?:من )?(?:شهر )?(\d{1,2})(?: (\d{4}))?(?: |$)/);
  if(explicit)return one(dateOf(explicit[3]?+explicit[3]:y,+explicit[2],+explicit[1]));
  // "يوم خمستعش شهر اثنعش"، وكذلك "15 كانون الأول".
  const tokens=tokenize(raw);
  const monthAt=tokens.indexOf('شهر');
  if(monthAt>0) {
    const before=tokens.slice(0,monthAt), at=before.lastIndexOf('يوم');
    const dd=at>=0?wordsToNumber(before,at+1):null, mm=wordsToNumber(tokens,monthAt+1);
    if(dd&&mm) {
      const yy=wordsToNumber(tokens,monthAt+1+mm.len);
      return one(dateOf(yy?yy.value:y,mm.value,dd.value));
    }
    if(mm&&mm.value>=1&&mm.value<=12&&!dd){ const first=dateOf(y,mm.value,1),last=dayKey(new Date(y,mm.value,0).getTime());return period(first,last,'شهر '+mm.value+' / '+y); }
  }
  for(let j=0;j<12;j++) {
    for(const month of [monthNames[j],monthOther[j]]) {
      const idx=(' '+s+' ').indexOf(' '+month+' ');
      if(idx<0)continue;
      const left=s.slice(0,idx).trim().split(' '), right=s.slice(idx+month.length).trim().match(/^\s*(\d{4})\b/);
      const dd=left[left.length-1];const yy=right?+right[1]:y;
      if(/^\d{1,2}$/.test(dd))return one(dateOf(yy,j+1,+dd));
      if(/\b\d{4}\b/.test(s)&&!right)continue;
      return period(dateOf(yy,j+1,1),dayKey(new Date(yy,j+1,0).getTime()),month+' '+yy);
    }
  }
  if(has(s,/(?:^| )(اول امس|قبل امس|قبل البارحه|قبل البارحة)(?: |$)/))return one(dayKey(shift(now,-2).getTime()));
  if(has(s,/(?:^| )(امس|البارحه|البارحة|مبارح)(?: |$)/))return {...one(dayKey(shift(now,-1).getTime())),label:'البارحة'};
  const ago=tokens.indexOf('قبل');
  if(ago>=0) {
    const val=wordsToNumber(tokens,ago+1);
    if(val&&val.value>=0&&val.value<=3650&&/^(يوم|ايام|يوما)$/.test(tokens[ago+1+val.len]||''))return one(dayKey(shift(now,-val.value).getTime()));
    if(tokens[ago+1]==='يومين')return one(dayKey(shift(now,-2).getTime()));
  }
  if(has(s,/(?:^| )(هذا|هال|هسه|الحالي) ?(?:ال)?اسبوع|(?:^| )الاسبوع (?:هذا|الحالي)/)) {
    const start=shift(now,-((d.getDay()+1)%7));return period(dayKey(start.getTime()),today,'هذا الأسبوع');
  }
  if(has(s,/(?:ال)?اسبوع (?:الماضي|الفات|السابق|اللي فات)|الاسبوع الي فات/)) {
    const start=shift(now,-((d.getDay()+1)%7)-7);return period(dayKey(start.getTime()),dayKey(shift(start.getTime(),6).getTime()),'الأسبوع الماضي');
  }
  if(has(s,/(?:^| )(هذا الشهر|هالشهر|الشهر الحالي|الشهر هذا)(?: |$)/))return period(dateOf(y,m,1),today,'هذا الشهر');
  if(has(s,/(?:^| )(الشهر الماضي|الشهر الفات|الشهر السابق|الشهر اللي فات|الشهر الي فات)(?: |$)/))return period(dayKey(new Date(y,m-2,1).getTime()),dayKey(new Date(y,m-1,0).getTime()),'الشهر الماضي');
  if(has(s,/(?:^| )(هاي السنه|هذه السنه|هذا العام|السنه الحاليه)(?: |$)/))return period(dateOf(y,1,1),today,'هذه السنة');
  const last=s.match(/(?:^| )اخر (\d{1,3}) (?:ايام|يوم)(?: |$)/);
  if(last&&+last[1]>0&&+last[1]<=366)return period(dayKey(shift(now,1-+last[1]).getTime()),today,'آخر '+last[1]+' يوم');
  for(let k=0;k<weekNames.length;k++)if((' '+s+' ').includes(' '+weekNames[k]+' ')){
    let delta=(d.getDay()-k+7)%7;if(!delta&&has(s,/الماضي|الفات|السابق/))delta=7;
    return one(dayKey(shift(now,-delta).getTime()));
  }
  if(has(s,/(?:^| )(اليوم|هاليوم|هسه|هسا|حاليا)(?: |$)/))return {...one(today),label:'اليوم'};
  if(has(s,/(?:^| )(كل الوقت|من البدايه|كل الحركات|طول الوقت|اجمالي التعاملات)(?: |$)/))return period('1900-01-01',today,'من البداية');
  if(has(s,/(?:^| )(تاريخ|يوم \d+|شهر \d+|قبل \d+|باجر|غدا|الشهر القادم|السنه الماضيه)(?: |$)/)||/\d{1,2}[/-]\d/.test(latin))return {error:'ما تحدد التاريخ بدقة. اذكر مثلًا يوم 15/12/2026 أو البارحة.'};
  return null;
}
export function parsePeriod(raw, now) {
  const r=String(raw||'').match(/(?:^|\s)من\s+(.+?)\s+(?:الى|إلى|لغاية|لحد)\s+(.+)/);
  if(r){const a=parseSingle(r[1],now),b=parseSingle(r[2],now);if(a&&b&&!a.error&&!b.error&&a.from<=b.to)return period(a.from,b.to,'من '+dateLabel(a.from)+' إلى '+dateLabel(b.to));return {error:'حدّد تاريخ بداية ونهاية صحيحين.'};}
  return parseSingle(raw,now);
}

const prefixes=new Set(['و','ل','ب','عن','ع','ala','من','عند']);
const commonNameWords=new Set(['اليوم','امس','البارحه','شكد','كم','منو','شنو','شوكت','دين','عليه','اخذ','دفع','حساب','سجل','مخزون','ربح','غاز','معمل','قشر','قناني','ممتلئ']);
function makeIndex(list) {
  const idx=new Map(), byId=new Map();
  for(const c of list) {
    if(!c||c.deleted||c.walkIn)continue;
    byId.set(c.id,c);
    for(const name of [c.name,...(c.aliases||[])]) {
      const words=clean(name).split(' ').filter(Boolean);
      if(!words.length)continue;
      const variants=[words];
      if(words.length>1&&/^(الحاج|حجي|حاج|السيد|سيد|استاذ|الاستاذ|شيخ|الشيخ|معمل|المعمل|مصنع)$/.test(words[0]))variants.push(words.slice(1));
      for(const v of variants)for(let len=1;len<=v.length;len++){
        if(len===1&&commonNameWords.has(v[0]))continue;
        const key=v.slice(0,len).join(' '), arr=idx.get(key)||[];
        if(!arr.includes(c.id))arr.push(c.id);
        idx.set(key,arr);
      }
    }
  }
  return {idx,byId};
}
function matchName(text,index) {
  const ts=clean(text).split(' '), hits=[];
  for(let a=0;a<ts.length;a++) {
    if(prefixes.has(ts[a]))continue;
    for(let n=1;n<=Math.min(7,ts.length-a);n++) {
      const phrase=ts.slice(a,a+n).join(' '), variants=[phrase];
      if(/^ل[^ل]/.test(phrase)&&phrase.length>3)variants.push(phrase.slice(1));
      if(phrase.startsWith('وال')&&phrase.length>4)variants.push(phrase.slice(1));
      for(const v of variants)if(index.idx.has(v))hits.push({a,n,ids:index.idx.get(v)});
    }
  }
  // Match every distinct mention, not merely the longest globally.
  const best=hits.filter(h=>!hits.some(k=>k.n>h.n&&k.a<=h.a&&k.a+k.n>=h.a+h.n));
  const uniq=new Set();best.forEach(h=>h.ids.forEach(id=>uniq.add(id)));const ids=Array.from(uniq);
  const used=new Set();best.forEach(h=>{for(let j=h.a;j<h.a+h.n;j++)used.add(j);});
  return {ids,rest:ts.filter((w,i)=>!used.has(i)).join(' ')};
}

function detect(s) {
  const when=has(s,/(?:شوكت|شوقت|يمته|متي|وقت|متي|اخر مره|اخر |آخر)/);
  if(has(s,/(?:^| )(سجل|سجلي|ضيف|اضف|احذف|امسح|عدل|غير|عدلي|سدد له|بيع له)(?: |$)/)&&!has(s,/كم|شكد|منو|شوكت|متي/))return 'write';
  if(has(s,/اكثر|اعلي|اكبر/)&&has(s,/دين|عليه|اطلب/))return 'top_debt';
  if(has(s,/اكثر|اعلي|اكبر/)&&has(s,/اخذ|يشتري|مبيعات|زبون/))return 'top_sale';
  if(has(s,/منو|من هم|من الزباين|اسماء/) && has(s,/يحتاج|يحتاجون|موعد/))return 'due';
  if(has(s,/ملاحظ|تذكير|تنبيه/))return 'notes';
  if(has(s,/ارباح|ربح|ربحت|خسار/))return 'profit';
  if(has(s,/مصاريف|مصروف|صرفت|صرفنا|نفقات/))return 'expense';
  if(has(s,/صندوق|نقد|كاش|فلوس بجيبي|فلوس عندي|السيوله/))return has(s,/دخل|داخل|دخلت|استلمنا/)?'cash_in':has(s,/طلع|خارج|خرج/)?'cash_out':'cash';
  if(has(s,/سعر|بشكد القنينه|بكم القنينه/))return 'price';
  if(has(s,/تسديد|تسدد|سدد/))return when?'last_settlement':'settlement';
  if(has(s,/دفع|مدفوع|انطاني|عطاني|اعطاني|وصلني/))return when?'last_payment':'payment';
  if(has(s,/اخر تعامل|اخر حركه|شوكت تعامل/))return 'last_activity';
  if(has(s,/اخذ|ياخذ|اشتر|شال|بعت|بيع|ببيع|مباع|باع|مبيعات|مبيعه|مبيوع|استلم الزبون/)) {
    if(when)return 'last_sale';
    return has(s,/قيمه|مبلغ|فلوس|مبيعات|ايراد/)?'sales_amount':'sold';
  }
  if(has(s,/رجع|رجعت|رجعلي|مرتجع/)&&has(s,/قشر|فارغ|فوارغ/))return 'returned';
  if(has(s,/امانه|امانات|بذمته قناني|عنده قناني|عندهم قناني/))return 'held';
  if(has(s,/مخزون|ممتل|مليان|مليان|قشر|فارغ|فوارغ|قناني عندي|قناني معي|كم عندي قناني|شكد عندي قناني/))return 'stock';
  if(has(s,/يطلبني|يطلبنا|يطلبوني|له علينا|لهم علينا|لهم عندي|له عندي|دائن|رصيد دائن/))return 'credit';
  if(has(s,/دين|ديون|عليه|عليهم|عليها|باقي|اطلب|حساب|رصيد|بذمه|مستحق/))return 'balance';
  if(has(s,/عدد الزباين|كم زبون|شكد زبون|عدد الزبائن/))return 'customer_count';
  if(has(s,/يحتاج|موعده/))return 'need';
  return '';
}
const currentMetrics=new Set(['balance','credit','held','stock','cash','customer_count','top_debt','due','need','price','notes']);
const individualOnly=new Set(['last_activity','last_sale','last_payment','last_settlement','need']);
const globalWords=/معامل|معمل|مصانع|الزباين|الزبائن|الجميع|كل الزب|اجمالي|المجموع|مجموع|عندي|بعت|بعنا|ربح|مصاريف|صرفت|صندوق|مخزون|منو|من هم|عليهم|مبيعات|تذكير|ملاحظ|سعر|عدد الزب|قناني عندي/;
// Fallback to conversation context only if residual words are known. An unknown explicit name must never inherit the last customer.
const followWords=new Set(('و زين طيب حجي حاج استاذ سيد ممكن لو سمحت هسه هسا عند عندي عندنا عدنا عدِي عدي عنديها بعد وبعدين بعدين وهو وهي وياه وياها اله الها له لها عنه عنها عنده عندها عليه عليها عليهم منه منها '+
 'شكد اشكد شقد اشقد كم شكثر شنو شوكت شوقت يمته متي كيف متى هل هو هي '+
 'باقي الدين دين ديون حساب الحساب رصيد الرصيد اطلبه يطلبني يطلبنا يطلبوني يطلب يدين دفع دفعه دفعها سدد تسديد سددله مدفوع مدفوعه اخذ اخذت ياخذ يشتري اشترى اشتري شال باع بعت بعتله انطاني اعطاني عطاني وصلني مبلغ قيمه فلوس '+
 'قناني قنينه قنينتين قشر قشره فارغ امانه امانات رجع رجعلي اخر مره آخر التعامل تعامل حركه وقت هذا هذي الشهر الاسبوع اليوم البارحه امس الفات الماضي الحالي قبل يوم يومين ايام تاريخ شهر سنه '+
 'سعر السعر اسعار سعرها سعره التذكيرات تذكيرات تذكير ملاحظات الملاحظات ملاحظه موعد مواعيد مبيعات المبيعات مبيع بعت بعنا بعتنا الربح الارباح ربحي ربحت ربح الربح مصاريف المصاريف مصروفي صرفت صرفنا المصروفات المصروف الزبائن الزباين زباين زبائن الزبون زبون المعمل المعامل معمل معامل مصانع مجموع المجموع اجمالي اكثر الاكثر اعلى اكبر يحتاج يحتاجون متوقع عدد ممتلئ ممتلئه مليان قشور فوارغ فارغه المخزون مخزون المخزن بالمخزن السياره بالسياره فلوس الصندوق صندوق كاش نقد رصيدنا النقد الدخل الداخل الخارج دخل دخلت طلع خرج تسديدات التسديدات التسديد دفعوا دفعو ديونهم امانات الامانات لهم علينا له الينا هالشهر هالاسبوع الاسبوع هاي السنه هذا العام الماضي السابق الفات اللي الي لحد لغاية منو هم اسماء غاز الغاز حاجه احتياج مبيوع مبيعاتك مبيعاتنا بيعت ابيع ابيعكم قيمه قيمة دفعن دفعنا دفعات دفعاته مستلم مستلمه استلمنا نحتاج شنو شني كم قناني قنينة قنانيه قنانيهم كلهم رجعو رجعوا ترجيع اجمالي اجماليه واردات ايرادات صافي صافيه كلي الكلي متبقي المتبقي باقيله باقيله باقيلها باقيلهم باقيلنا شكدله شكدلها سددوا سددو سددت سددلي مسدد مستحق مستحقات استحقاق مستحقة للمعامل للزبائن ارباحنا مبيعي عدي فلوسنا احتاج ' +
 'الاحد الاثنين الثلاثاء الاربعاء الخميس الجمعه السبت كانون الثاني الاول شباط اذار نيسان ايار حزيران تموز اب ايلول تشرين يناير فبراير مارس ابريل مايو يونيو يوليو اغسطس سبتمبر اكتوبر نوفمبر ديسمبر من الى ala كل الوقت البدايه في ب على بـ يا').split(' ').filter(Boolean).map(clean));
function canFollow(s) {return s.split(' ').every(w=>!w||/^\d+$/.test(w)||followWords.has(w)||!!wordsToNumber([w],0)||['و','ب','بال','ال','ل','لل'].some(p=>w.startsWith(p)&&followWords.has(w.slice(p.length))));}
const queryHelp='اسألني عن الديون أو المخزون أو البيع أو التسديد. مثلًا: شكد باقي على أحمد؟';
function spoken(s) {
  // A voice gets pronounceable numbers, pauses, and common Iraqi bottle forms; the ledger text stays unchanged.
  const counts=['صِفْر','واحدة','اثنين','ثلاث','أربع','خمس','سِتّ','سَبع','ثَمان','تِسع','عَشَر'];
  return String(s).replace(/(\d{1,2})\/(\d{1,2})\/(\d{4})/g,(_,d,m,y)=>'يوم '+numberWords(+d)+' شهر '+numberWords(+m)+' سنة '+numberWords(+y))
    .replace(/([\d,]+) دينار/g,(_,v)=>amountWords(+v.replace(/,/g,'')))
    .replace(/([\d,]+) (قنينة|قشرة)(?=\s|[.،:؛]|$)/g,(_,v,kind)=>{
      const n=+v.replace(/,/g,''), bottle=kind==='قنينة', single=bottle?'قَنّينة':'قِشْرة';
      if(n===1)return single+' وَحْدة';
      if(n===2)return bottle?'قَنّينتين':'قِشْرتين';
      if(n>=3&&n<=10)return counts[n]+' '+(bottle?'قَناني':'قِشِر');
      return numberWords(n)+' '+single;
    })
    .replace(/[\d,]+/g,v=>numberWords(+v.replace(/,/g,'')))
    .replace(/(^|\s)(عليه|عليهم|باقي|ممتلئة|أمانة|المعمل)(?=\s|[.،:؛]|$)/g,(_,a,w)=>a+({'عليه':'عَلَيه','عليهم':'عَلَيهِم','باقي':'بَاقي','ممتلئة':'مُمتَلِئة','أمانة':'أَمانة','المعمل':'المَعمَل'}[w]))
    .replace(/\s*·\s*/g,'، ').replace(/\s*:\s*/g,'، ');
}
function result(text,ctx,extra) {return Object.assign({text,speech:spoken(text),context:ctx||{}},extra||{});}
function balanceText(name,b) {return b>0?name+' باقي عليه '+money(b):b<0?name+' إله علينا '+money(-b):'حساب '+name+' صافٍ، ما عليه شي ولا إله شي.';}
function currentHeld(name,h) {return h<0?'أمانة '+name+' بيها تعارض قديم، لازم تراجع الحركات.':name+' عنده '+num(h)+' قنينة أمانة.';}
function movementRange(moves,p) {return moves.filter(m=>!m.opening&&dayKey(m.at)>=p.from&&dayKey(m.at)<=p.to);}
function todayPeriod(t){const k=dayKey(t);return period(k,k,'اليوم');}
function allPeriod(t){return period('1900-01-01',dayKey(t),'من البداية');}
function lastOf(moves,pred){for(let j=moves.length-1;j>=0;j--)if(!moves[j].opening&&pred(moves[j]))return moves[j];return null;}

export function createAssistant() {
  let csRef=null, fsRef=null, csIndex, fsIndex;
  return function ask(raw,data,previous,selected) {
    const context=previous||{}, now=data.now==null?Date.now():data.now, x=data.x;
    const customers=data.customers||[], factories=data.factories||[];
    if(csRef!==customers){csRef=customers;csIndex=makeIndex(customers);}
    if(fsRef!==factories){fsRef=factories;fsIndex=makeIndex(factories);}
    const q=String(raw||'').trim().slice(0,240);
    if(!q&&!selected)return result('ما سمعت السؤال. اضغط وتكلّم مرة ثانية.',context);
    if(has(clean(q),/^(مرحبا|هلا|السلام عليكم|اهلا|شلونك|صباح الخير|مساء الخير)$/))return result('هلا بيك! آني مساعد وكيل الغاز. '+queryHelp,context);
    // Tap or voice selection resolves only an outstanding question and never writes.
    if(selected&&context.pending){
      const choice=context.pending.choices.find(c=>c.id===selected);
      if(choice)return ask(context.pending.question,data,{...context,pending:null,force:choice},null);
    }
    if(context.pending&&!selected){
      const ord=['الاول','الثاني','الثالث','الرابع','الخامس','السادس'];
      const k=ord.indexOf(clean(q).replace(/^اختار /,''));
      if(k>=0&&context.pending.choices[k])return ask(q,data,context,context.pending.choices[k].id);
      const choices=context.pending.choices.filter(c=>clean(c.name)===clean(q));
      if(choices.length===1)return ask(q,data,context,choices[0].id);
    }
    const s=clean(q);
    const p=parsePeriod(q,now);
    if(p&&p.error)return result(p.error,context);
    const namedFactory=has(s,/(?:^| )(معمل|المعمل|المعامل|معامل|مصنع)(?: |$)/);
    const cMatch=matchName(q,csIndex), fMatch=namedFactory?matchName(q,fsIndex):{ids:[],rest:s};
    const index=namedFactory?fsIndex:csIndex, matched=namedFactory?fMatch:cMatch;
    let ids=matched.ids;
    if(context.force){ids=[context.force.id];}
    if(ids.length>1){
      const choices=ids.slice(0,6).map(id=>({id,name:index.byId.get(id).name,kind:namedFactory?'factory':'customer'}));
      return result('اكو أكثر من اسم مطابق. اختار الشخص المقصود.',{pending:{question:q,choices}},{choices});
    }
    let who=ids.length?index.byId.get(ids[0]):null;
    const rest=matched.rest||s;
    let metric=detect(rest);
    if(!metric&&who)metric=detect(s);
    if(metric==='write')return result('آني أجاوب على الاستفسارات بس. إذا تريد تسجّل عملية استخدم زر سجّل.',context);
    // Date-only and name-only follow-ups inherit the explicit prior intent.
    if(!metric&&(p||who)&&context.metric)metric=context.metric;
    if(!metric&&who&&/شكد|شقد|كم/.test(rest)&&canFollow(rest))metric='balance';
    if(!metric)return result(queryHelp,context);
    let kind=namedFactory?'factory':'customer';
    // no fallback on "كم أخذ محمد" when محمد is not a known name
    const follow=!!context.id&&!who&&!namedFactory&&!globalWords.test(rest)&&canFollow(rest);
    if(follow){
      kind=context.kind||'customer';
      who=(kind==='factory'?fsIndex:csIndex).byId.get(context.id)||null;
    }
    if(!who&&context.force)return result('الاسم لم يعد موجودًا في الدفتر. اختار اسمًا آخر.',{});
    if(!canFollow(rest)&&!context.force){
      return result('ما لكيت الاسم أو ما فهمت المطلوب بالضبط. اذكر اسم الزبون الكامل وسؤالك.',{});
    }
    if(!who&&individualOnly.has(metric))return result('اذكر اسم الزبون حتى أجاوبك بدقة.',{});
    if(!who&&(metric==='balance'||metric==='credit')&&!globalWords.test(rest))return result('تقصد أي زبون؟ اذكر اسمه الكامل، أو اسأل عن مجموع الديون.',{});
    if(p&&metric==='price'&&p.from!==p.to)return result('اذكر يومًا واحدًا للسعر، أو اسأل عن السعر الحالي.',context);
    if(p&&currentMetrics.has(metric)&&!['notes','price'].includes(metric)){
      // current balances may not be presented as historical balances
      if(p.to!==dayKey(now)||p.from!==p.to)return result('هذا الرصيد أحسبه حسب الوضع الحالي. إذا تريد كشف حركة بتاريخ محدد اسأل عن البيع أو التسديد في ذلك اليوم.',context);
    }
    let range=p||((follow&&context.period&&!currentMetrics.has(metric))?context.period:null)||(who?allPeriod(now):todayPeriod(now));
    const next={id:who&&who.id,kind:who?kind:null,metric,period:range};
    const extra=who?{route:'#/'+(kind==='factory'?'factory/':'customer/')+who.id}:{};
    const entity=who?who.name:'';
    const readMoves=()=>who?(data.movesOf?data.movesOf(kind==='factory'?'factoryId':'customerId',who.id):x.moves.filter(m=>m[kind==='factory'?'factoryId':'customerId']===who.id)):x.moves;
    if(kind==='factory'){
      if(who){
        const st=x.fac[who.id];
        if(!st)return result('ما لكيت حساب المعمل.',{});
        if(metric==='balance'||metric==='credit')return result(st.FB>0?entity+' يطلبنا '+money(st.FB):st.FB<0?'إلنا عند '+entity+' '+money(-st.FB):'حساب '+entity+' صافٍ.',next,extra);
        if(metric==='held'||metric==='stock')return result(st.AF<0?'رصيد القشر عند المعمل بيه تعارض.': 'عند '+entity+' '+num(st.AF)+' قنينة قشر.',next,extra);
        if(metric==='payment'||metric==='settlement') {const v=movementRange(readMoves(),range).reduce((a,m)=>a+(m.kind==='fac_pay'?dnum(m.amount):['fac_recv','fac_swap','purchase'].includes(m.kind)?dnum(m.paid):0),0);return result('دفعنا إلى '+entity+' '+money(v)+' '+range.label+'.',next,extra);}
        return result('اسأل عن حساب المعمل أو القشر اللي عنده أو التسديدات.',context);
      }
      if(metric==='balance'||metric==='credit')return result('المعامل تطلبنا '+money(x.facDebt)+'، وإلنا عندها '+money(x.facCredit)+'.',next);
      if(metric==='held'||metric==='stock')return result(x.AF<0?'رصيد القشر عند المعامل بيه تعارض.':'عند المعامل '+num(x.AF)+' قنينة قشر.',next);
    }
    if(who&&kind==='customer'){
      const st=x.cust[who.id];
      if(!st)return result('ما لكيت حساب الزبون.',{});
      if(metric==='balance'||metric==='credit')return result(balanceText(entity,st.B)+(st.H>0?'، وعنده '+num(st.H)+' قنينة أمانة.':''),next,extra);
      if(metric==='held'||(metric==='stock'&&has(s,/عند/)))return result(currentHeld(entity,st.H),next,extra);
      if(metric==='need')return result(!st.need?'ما عدنا مشتريات كافية حتى نتوقع احتياج '+entity+'.':st.need.dueIn<=0?entity+' متوقع يحتاج غاز هسه، حسب عادته بالشراء.':entity+' متوقع يحتاج غاز بعد '+num(st.need.dueIn)+' يوم.',next,extra);
      if(metric==='price'){
        const pr=data.priceOf&&data.priceOf(who,p?p.from:dayKey(now));
        return result(pr==null?'ماكو سعر محدد لهذا الزبون.':'سعر القنينة لـ '+entity+' '+money(pr)+(p?' '+p.label:'')+'.',next,extra);
      }
      const moves=readMoves(), scope=p?movementRange(moves,p):moves;
      if(metric==='last_activity'||metric==='last_sale'||metric==='last_payment'||metric==='last_settlement'){
        const m=lastOf(scope,z=>metric==='last_activity'||(metric==='last_sale'?isSale(z.kind):metric==='last_settlement'?z.kind==='payment'&&dnum(z.amount)>0:(z.kind==='payment'&&dnum(z.amount)>0||isSale(z.kind)&&dnum(z.paid)>0)));
        if(!m)return result('ماكو حركة مطابقة باسم '+entity+(p?' '+p.label:'')+'.',next,extra);
        next.lastId=m.id;next.period=one(dayKey(m.at));
        return result(metric==='last_sale'?'آخر شراء لـ '+entity+' كان '+next.period.label+'، أخذ '+num(m.full)+' قنينة.':(metric==='last_payment'||metric==='last_settlement')?'آخر دفعة من '+entity+' كانت '+next.period.label+'، '+money(m.kind==='payment'?m.amount:m.paid)+'.': 'آخر تعامل لـ '+entity+' '+next.period.label+'، '+describe(m,''),next,extra);
      }
      if(follow&&!p&&metric==='payment'&&context.lastId){
        const m=moves.find(z=>z.id===context.lastId&&!z.opening);
        if(m&&isSale(m.kind))return result('بهاي العملية دفع '+money(m.paid||0)+'.',{...next,lastId:m.id},extra);
      }
      const list=movementRange(moves,range);
      if(['sold','sales_amount','payment','settlement','returned'].includes(metric)){
        const v=list.reduce((a,m)=>a+(metric==='sold'?(isSale(m.kind)?dnum(m.full):0):metric==='sales_amount'?(isSale(m.kind)?dnum(m.amount)-dnum(m.discount):0):metric==='returned'?(m.kind==='empty_return'||m.kind==='sale'?dnum(m.empty):0):metric==='settlement'?(m.kind==='payment'?dnum(m.amount):0):m.kind==='payment'?dnum(m.amount):isSale(m.kind)?dnum(m.paid):0),0);
        return result(metric==='sold'?entity+' أخذ '+num(v)+' قنينة '+range.label+'.':metric==='sales_amount'?'قيمة مبيعات '+entity+' '+money(v)+' '+range.label+'.':metric==='returned'?entity+' رجّع '+num(v)+' قشرة '+range.label+'.':metric==='settlement'?entity+' سدد من الدين '+money(v)+' '+range.label+'.':entity+' دفع '+money(v)+' '+range.label+'، تشمل التسديد والمدفوع عند البيع.',next,extra);
      }
    }
    if(metric==='notes'){
      const notes=(data.notes||[]).filter(n=>!n.deleted&&!n.done&&(!who||(kind==='factory'?n.factoryId:n.customerId)===who.id));
      const due=notes.filter(n=>n.remindAt&&n.remindAt<=now);
      return result('عندك '+num(notes.length)+' ملاحظة غير منجزة'+(due.length?'، منها '+num(due.length)+' تذكير مستحق.':'.')+(due.length?' أول تذكير: '+String(due[0].text||'').slice(0,100):''),next,{route:'#/notes'});
    }
    if(who)return result('ما أقدر أجاوب هذا السؤال باسم زبون. اسأل عن رصيده أو مشترياته أو تسديداته.',context);
    if(metric==='stock'){
      const loc=has(s,/السياره/)?'car':has(s,/بالمخزن|في المخزن/)?'wh':null, st=loc?x.locs[loc]:x;
      if(st.F<0||st.E<0)return result('أكو تعارض بالمخزون لازم تراجعه قبل اعتماد العدد.',next,{route:'#/stock'});
      const title=loc==='car'?'بالسيارة':loc==='wh'?'بالمخزن':'عندك';
      return result(title+' '+(has(s,/قشر|فارغ|فوارغ/)&&!has(s,/ممتل|مليان/)?num(st.E)+' قشرة فارغة.':has(s,/ممتل|مليان/)&&!has(s,/قشر|فارغ/)?num(st.F)+' قنينة ممتلئة.':num(st.F)+' قنينة ممتلئة و '+num(st.E)+' قشرة فارغة.'),next,{route:'#/stock'});
    }
    if(metric==='cash')return result(x.cash<0?'رصيد الصندوق عليه عجز '+money(x.cash)+'.':'بالصندوق '+money(x.cash)+'.',next);
    if(metric==='balance')return result('الزبائن عليهم إلنا '+money(x.debtTotal)+'، وإلهم علينا '+money(x.creditTotal)+'.',next,{route:'#/customers'});
    if(metric==='credit')return result('للزبائن علينا '+money(x.creditTotal)+'.',next,{route:'#/customers'});
    if(metric==='held')return result(x.H<0?'أكو تعارض بالأمانات.':'عند الزبائن '+num(x.H)+' قنينة أمانة.',next,{route:'#/stock'});
    if(metric==='customer_count')return result('عندك '+num(csIndex.byId.size)+' زبون مسجل.',next,{route:'#/customers'});
    if(metric==='top_debt'){
      const a=customers.map(c=>({c,b:x.cust[c.id]&&x.cust[c.id].B||0})).filter(o=>!o.c.walkIn&&!o.c.deleted&&o.b>0).sort((a,b)=>b.b-a.b);
      return result(a.length?'أكثر زبون عليه دين: '+a[0].c.name+'، عليه '+money(a[0].b)+'.':'ماكو زبائن عليهم دين.',a.length?{...next,id:a[0].c.id,kind:'customer',metric:'balance'}:next,a.length?{route:'#/customer/'+a[0].c.id}:{route:'#/customers'});
    }
    if(metric==='due'){
      const a=customers.filter(c=>!c.walkIn&&x.cust[c.id]&&x.cust[c.id].need&&x.cust[c.id].need.dueIn<=0);
      return result(a.length?'متوقع '+num(a.length)+' زبون يحتاج غاز اليوم. '+a.slice(0,5).map(c=>c.name).join('، ')+(a.length>5?'، والبقية بقائمة الزبائن.':'.'):'ماكو زبون متوقع يحتاج غاز اليوم، حسب سجل المشتريات.',next,{route:'#/customers'});
    }
    if(metric==='top_sale'){
      const tally=new Map();for(const m of movementRange(x.moves,range))if(isSale(m.kind)&&csIndex.byId.has(m.customerId))tally.set(m.customerId,(tally.get(m.customerId)||0)+dnum(m.full));
      const a=Array.from(tally).sort((a,b)=>b[1]-a[1]);
      return result(a.length?'أكثر زبون أخذ غاز '+range.label+': '+csIndex.byId.get(a[0][0]).name+'، '+num(a[0][1])+' قنينة.':'ماكو مبيعات مسجلة '+range.label+'.',next,a.length?{route:'#/customer/'+a[0][0]}:{});
    }
    if(metric==='price'){
      const v=data.priceOf&&data.priceOf(null,p?p.from:dayKey(now));
      return result(v==null?'ماكو سعر محدد للقنينة.':'سعر القنينة '+money(v)+(p?' '+p.label:'')+'.',next);
    }
    const t=sumDays(x.days,range.from,range.to);
    const labels={sold:['بعت','قنينة'],sales_amount:['قيمة المبيعات','دينار'],payment:['مجموع دفعات الزبائن','دينار'],settlement:['مجموع تسديد الديون (بدون المدفوع عند البيع)','دينار'],expense:['المصاريف','دينار'],cash_in:['النقد الداخل','دينار'],cash_out:['النقد الخارج','دينار'],returned:['القشر المستلم','قشرة']};
    if(metric==='profit'){
      if(t.costMissing)return result('الربح مو دقيق لأن تكلفة '+num(t.costMissing)+' عملية بيع غير مسجلة. كمّل التكاليف حتى نحسبه.',next,{route:'#/reports'});
      return result((t.profit<0?'الخسارة ':'صافي الربح ')+range.label+' '+money(t.profit)+'.',next,{route:'#/reports'});
    }
    const values={sold:t.sold,sales_amount:t.sales,payment:metric==='payment'?movementRange(x.moves,range).reduce((a,m)=>a+(m.kind==='payment'?dnum(m.amount):isSale(m.kind)?dnum(m.paid):0),0):0,settlement:t.payments,expense:t.expenses,cash_in:t.cashIn,cash_out:t.cashOut,returned:t.emptiesIn};
    if(labels[metric])return result(labels[metric][0]+' '+range.label+' '+(labels[metric][1]==='دينار'?money(values[metric]):num(values[metric])+' '+labels[metric][1])+'.',next,{route:'#/reports'});
    return result(queryHelp,context);
  };
}
