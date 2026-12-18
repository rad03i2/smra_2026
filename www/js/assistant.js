// واجهة المساعد. لا تجهيز للصوت ولا للفهرس قبل أن يفتحه المستخدم.
// نفس Voice المستخدم في «سجّل»، لكن الاستعلامات قراءة فقط؛ الصوت الخارج محلي.
import { createAssistant } from './assistant-core.js';
import * as M from './model.js';
import * as S from './store.js';
import * as SY from './sync.js';
import * as V from './voice.js';
import { icon, openSheet, topSheet, toast } from './ui.js';
import { fmtTime, esc } from './util.js';
import { haptic } from './fx.js';

const BOT=()=>'<svg class="ic assistant-bot" aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M12 3v3m-2-3h4M5 9V8a2 2 0 0 1 2-2h10a2 2 0 0 1 2 2v1m-14 0H4a2 2 0 0 0-2 2v4a2 2 0 0 0 2 2h1m14-8h1a2 2 0 0 1 2 2v4a2 2 0 0 1-2 2h-1M5 9v9a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2V9M9 16h6"/><circle cx="9" cy="12" r="1" fill="currentColor"/><circle cx="15" cy="12" r="1" fill="currentColor"/></svg>';
const nativeSpeech=()=>window.Capacitor&&window.Capacitor.isNativePlatform&&window.Capacitor.isNativePlatform()&&window.Capacitor.Plugins.AssistantSpeech;
function allowed(){return !document.hidden&&!document.documentElement.classList.contains('locked')&&!SY.gateRequired()&&!SY.loading();}
let active=null;
function data(){
  return {now:Date.now(),x:M.ix(),customers:M.customers(),factories:M.factories(),notes:S.all('notes'),movesOf:M.movesOf,
    priceOf:(c,day)=>{const parts=day.split('-').map(Number);return M.priceNow(c,new Date(parts[0],parts[1]-1,parts[2]).getTime(),false).price;}};
}
function freshness(){
  if(!SY.available())return 'بيانات الجهاز';
  const st=SY.status();
  if(st.pending||st.state==='offline'||st.state==='err'||(typeof navigator!=='undefined'&&navigator.onLine===false))return 'حسب بيانات الجهاز · '+(st.pending?'تغييرات بانتظار المزامنة':'قد تتأخر بيانات السحابة');
  return st.at?'آخر مزامنة '+fmtTime(st.at):'حسب آخر بيانات متزامنة';
}
function stale(){const st=SY.status();return SY.available()&&(!st.at||st.pending||st.state==='offline'||st.state==='err'||(typeof navigator!=='undefined'&&navigator.onLine===false));}

const VOICE_PREF='gas.assistant.voice';
function webPreferred(){try{return localStorage.getItem(VOICE_PREF)||'';}catch(e){return '';}}
function webVoices(){
  const synth=window.speechSynthesis;
  if(!synth||!synth.getVoices)return [];
  return synth.getVoices().filter(v=>v.localService&&/^ar(?:-|$)/i.test(v.lang||''));
}
function localVoice(){
  const list=webVoices(), preferred=webPreferred();
  return list.find(v=>(v.voiceURI||v.name)===preferred)||list.find(v=>/ar-IQ/i.test(v.lang))||list[0]||null;
}
function webInfo(){
  const current=localVoice();
  return {state:current?'ready':'no_arabic_voice',selected:current?(current.voiceURI||current.name):'',preferred:webPreferred(),
    voices:webVoices().map(v=>({id:v.voiceURI||v.name,locale:v.lang,country:'',quality:0}))};
}
function createSpeaker(){
  const plugin=nativeSpeech();
  let prep=null, playing=false, browserUtterance=null, browserDone=null;
  function prepare(){
    if(!prep)prep=plugin?plugin.prepare().catch(()=>({state:'unavailable'})):Promise.resolve(webInfo());
    return prep;
  }
  async function speak(text,isCurrent){
    const status=await prepare();
    if(!isCurrent())return {state:'stopped'};
    if(status.state!=='ready'){prep=null;return status;}
    playing=true;
    try {
      if(plugin)return await plugin.speak({text:String(text).slice(0,1500)});
      const v=localVoice();
      if(!v||!window.SpeechSynthesisUtterance)return {state:'no_arabic_voice'};
      return await new Promise(resolve=>{
        browserDone=resolve;
        const u=new window.SpeechSynthesisUtterance(text);
        browserUtterance=u;u.voice=v;u.lang=v.lang;u.rate=0.97;
        const done=state=>{if(browserUtterance!==u)return;browserUtterance=null;browserDone=null;resolve({state});};
        u.onend=()=>done('done');u.onerror=()=>done('error');
        window.speechSynthesis.speak(u);
      });
    } catch(e){return {state:'error'};}
    finally {playing=false;}
  }
  function stop(){
    if(!playing)return Promise.resolve();
    playing=false;
    if(plugin)return plugin.stop().catch(()=>{});
    if(browserDone){const done=browserDone;browserDone=null;browserUtterance=null;done({state:'stopped'});}
    try{window.speechSynthesis.cancel();}catch(e){}
    return Promise.resolve();
  }
  async function settings(){prep=null;return plugin?plugin.settings().catch(()=>({state:'unavailable'})):{state:'unavailable'};}
  async function choose(id){
    await stop();
    if(plugin){
      const r=await plugin.selectVoice({id}).catch(()=>({state:'unavailable'}));
      prep=r.state==='ready'?Promise.resolve(r):null;return r;
    }
    if(id&&!webVoices().some(v=>(v.voiceURI||v.name)===id))return {state:'unavailable'};
    try{localStorage.setItem(VOICE_PREF,id);}catch(e){return {state:'unavailable'};}
    const r=webInfo();prep=Promise.resolve(r);return r;
  }
  function refresh(){prep=null;return prepare();}
  return {prepare,speak,stop,settings,choose,refresh,playing:()=>playing};
}
function openAssistant(){
  if(!allowed())return null;
  if(active&&topSheet()===active.sheet)return active;
  if(topSheet())return null; // النوافذ الأخرى لا يُستولى على الميكروفون منها.
  const ask=createAssistant(),speaker=createSpeaker();
  let context={},history=[],seq=0,closed=false,listening=false,processing=false,owner=0;
  let speechError='',finalText='',heard='',state='idle',micPress=null;
  const body='<div class="assistant-status"><span class="assistant-mark">'+BOT()+'</span><div><b data-as-status>اسألني عن حساباتك</b><span data-as-fresh></span></div><button type="button" class="icon-btn assistant-quiet" data-as-stop aria-label="إيقاف الصوت" hidden>'+icon('stop')+'</button></div>'+
    '<div class="assistant-history" data-as-history aria-live="polite"></div>'+
    '<div class="assistant-question" data-as-current hidden></div>'+
    '<div class="assistant-voice-tip" data-as-voice-tip hidden>صوت النطق العربي غير جاهز. يمكنك الاستماع بعد اختيار صوت للهاتف؛ الإجابة المكتوبة تبقى متاحة. <button type="button" class="link" data-as-settings>إعدادات النطق</button></div>';
  const foot='<div class="assistant-controls"><button type="button" class="btn assistant-key" data-as-key aria-label="الكتابة عند الحاجة">'+icon('pencil')+'</button>'+
    '<button type="button" class="btn primary assistant-mic" data-as-mic aria-label="اضغط وتكلّم">'+icon('mic')+'<span>تكلّم</span></button>'+
    '<button type="button" class="btn assistant-key" data-as-settings aria-label="اختيار الصوت">'+icon('volume')+'</button></div>'+
    '<div class="assistant-input" data-as-entry hidden><input class="input" data-as-input placeholder="اكتب سؤالك…" autocomplete="off" enterkeyhint="send" maxlength="240">'+
    '<button type="button" class="btn assistant-send" data-as-send aria-label="إرسال السؤال">'+icon('chevron-left')+'</button></div>';
  const api={sheet:null,start:null,stop:null,cancel:null,close:null,tap:null};
  function live(n){return !closed&&allowed()&&n===seq;}
  const sheet=openSheet({title:'مساعد سمرة',cls:'assistant-sheet rec-floating',body,foot,
    onOpen(el,sh){
      api.sheet=sh;active=api;
      const q=s=>el.querySelector(s), inp=q('[data-as-input]'), hist=q('[data-as-history]'), cur=q('[data-as-current]');
      const mic=q('[data-as-mic]'), status=q('[data-as-status]'), info=q('[data-as-fresh]'), tip=q('[data-as-voice-tip]'), stop=q('[data-as-stop]');
      const cls=document.documentElement.classList;
      cls.add('assistant-open');sh.scrim.classList.add('rec-backdrop');info.textContent=freshness();
      const entry=q('[data-as-entry]');entry.hidden=true;
      const showEntry=(focus)=>{entry.hidden=false;if(focus)inp.focus();};
      const viewState=(s)=>{
        state=s;
        const on=s==='listen', wait=s==='process', speak=s==='speak';
        cls.toggle('assistant-listening',on);cls.toggle('assistant-speaking',speak);
        mic.classList.toggle('on',on);mic.innerHTML=icon(on?'stop':'mic')+'<span>'+(on?'إنهاء الاستماع':'تكلّم')+'</span>';
        mic.setAttribute('aria-label',on?'أوقف التسجيل':'اضغط وتكلّم');
        stop.hidden=!speak;
        status.textContent=on?'أسمعك…':wait?'أفهم السؤال…':speak?'أجاوبك…':'اسألني عن حساباتك';
        if(!on&&!wait){cur.hidden=true;cur.textContent='';}
      };
      function paint(){
        if(!history.length) {
          hist.innerHTML='<div class="assistant-empty"><b>هلا بيك!</b><p>اسألني عن الدين أو البيع أو المخزون.</p></div>';
        } else {
          hist.innerHTML=history.map(o=>o.user?'<div class="as-message as-user">'+esc(o.user)+'</div>':
            '<div class="as-answer"><div class="as-message as-bot">'+esc(o.answer.text)+'</div>'+
            (o===history[history.length-1]&&o.answer.choices?'<div class="as-choices">'+o.answer.choices.map(c=>'<button type="button" class="btn block" data-as-choice="'+esc(c.id)+'">'+esc(c.name)+'</button>').join('')+'</div>':'')+
            (o===history[history.length-1]&&o.answer.route?'<button type="button" class="link as-open" data-href="'+esc(o.answer.route)+'">عرض التفاصيل '+icon('chevron-left','s')+'</button>':'')+'</div>').join('');
        }
        hist.scrollTop=hist.scrollHeight;
        info.textContent=freshness();
      }
      async function speak(r,n){
        if(!live(n))return;
        viewState('speak');
        const msg=(stale()?'حسب بيانات الجهاز، ':'')+r.speech;
        const res=await speaker.speak(msg,()=>live(n)&&!listening&&!processing);
        if(!live(n))return;
        tip.hidden=!(res.state==='no_arabic_voice'||res.state==='unavailable'||res.state==='error');
        viewState('idle');
      }
      function answer(text,pick){
        if(!allowed()||closed)return;
        const n=++seq;
        listening=false;processing=false;
        if(V.listening())V.cancel();
        speaker.stop();
        inp.value='';inp.blur();entry.hidden=true;viewState('idle');
        try {
          const r=ask(text,data(),context,pick);
          context=r.context||{};
          if(text)history.push({user:text});
          else if(pick&&r.text)history.push({user:'تحديد الاسم'});
          history.push({answer:r});
          if(history.length>16)history=history.slice(-16);
          paint();speak(r,n);
        } catch(e){
          history.push({answer:{text:'تعذّر قراءة الدفتر. جرّب مرة ثانية.'}});paint();viewState('idle');
        }
      }
      function released(token){
        if(owner!==token||!listening)return;
        listening=false;processing=true;viewState('process');
        if(V.listening())V.stop();
        else {processing=false;viewState('idle');}
      }
      function cancel(){
        seq++;owner=0;listening=false;processing=false;
        if(V.listening())V.cancel();
        speaker.stop();viewState('idle');
      }
      async function start(token){
        if(!allowed()||closed||!V.supported()){
          if(!closed){showEntry(false);toast('الميكروفون غير متاح هنا. اكتب السؤال بدلًا منه.',{kind:'err'});}
          return;
        }
        const n=++seq;owner=token;heard='';finalText='';speechError='';
        // If another utterance is playing, silence it before microphone capture.
        const speaking=speaker.playing();
        const stopped=speaker.stop();
        if(V.listening())V.cancel();
        listening=true;processing=false;inp.blur();entry.hidden=true;viewState('listen');
        cur.hidden=false;cur.textContent='تكلّم الآن…';
        if(speaking)await stopped;
        if(!live(n)||!listening)return;
        haptic('light');
        V.start({
          // نفس خدمة الهاتف التي يستعملها «سجّل»؛ لا نفرض حزمة غير مثبتة.
          onState(v){if(!live(n))return;if(v==='ready')speaker.prepare().then(r=>{if(live(n))tip.hidden=r.state==='ready';});if(v==='processing'){listening=false;processing=true;viewState('process');}},
          onPartial(t){if(!live(n))return;heard=t;cur.hidden=false;cur.textContent=t;},
          onFinal(t){if(!live(n))return;finalText=t;cur.hidden=false;cur.textContent=t||heard;},
          onError(msg){if(live(n))speechError=msg;},
          onEnd(){
            if(!live(n))return;
            listening=false;processing=false;viewState('idle');
            if(finalText.trim())answer(finalText.trim());
            else {
              // A recognizer timeout/error is not a trustworthy complete question.
              if(heard){inp.value=heard;showEntry(false);}
              toast(speechError||'ما سمعت السؤال كامل. حاول مجددًا أو عدّل النص.',{kind:'err'});
            }
          }
        }).catch(e=>{
          if(!live(n))return;listening=false;processing=false;viewState('idle');
          toast(e.message||'تعذّر تشغيل الميكروفون',{kind:'err'});
        });
      }
      api.start=start;api.stop=released;api.cancel=cancel;
      api.tap=()=>listening?released(owner):start(-1);
      api.close=()=>sh.close('assistant-close');
      // First tap on the mic starts as a toggle; a long press releases to finish.
      mic.addEventListener('pointerdown',e=>{
        if(!e.isPrimary||e.button!==0)return;
        micPress={id:e.pointerId,at:Date.now(),was:state==='listen'};
        try{mic.setPointerCapture(e.pointerId);}catch(err){}
        if(!micPress.was)start(e.pointerId);
      });
      mic.addEventListener('pointerup',e=>{
        if(!micPress||micPress.id!==e.pointerId)return;
        const p=micPress;micPress=null;
        if(p.was||Date.now()-p.at>=230)released(owner);
      });
      mic.addEventListener('pointercancel',()=>{micPress=null;cancel();});
      mic.addEventListener('click',e=>{if(e.detail===0){if(listening)released(owner);else start(-1);}e.preventDefault();});
      el.addEventListener('click',e=>{
        const t=e.target.closest('[data-as-send],[data-as-stop],[data-as-choice],[data-as-settings],[data-as-key]');
        if(!t)return;
        if(t.hasAttribute('data-as-stop')){seq++;speaker.stop();viewState('idle');return;}
        if(t.hasAttribute('data-as-settings')){closeAssistant();openAssistantVoiceSettings();return;}
        if(t.hasAttribute('data-as-key')){cancel();if(entry.hidden){showEntry(true);}else{entry.hidden=true;inp.blur();}return;}
        if(t.hasAttribute('data-as-choice')){answer('',t.getAttribute('data-as-choice'));return;}
        const text=inp.value.trim();if(text)answer(text);
      });
      inp.addEventListener('keydown',e=>{if(e.key==='Enter'){e.preventDefault();if(inp.value.trim())answer(inp.value.trim());}});
      inp.addEventListener('input',()=>{if(listening||processing)cancel();});
      if(!V.supported()){mic.disabled=true;showEntry(false);}
      paint();
      // لا نهيئ النطق قبل إرسال طلب الميكروفون. تجهّزه إشارة ready أو الإجابة.
    },
    onClose(){
      closed=true;seq++;listening=false;processing=false;
      if(V.listening())V.cancel();speaker.stop();
      document.documentElement.classList.remove('assistant-open','assistant-listening','assistant-speaking');
      history=[];context={};if(active===api)active=null;
    }
  });
  api.sheet=sheet;
  return api;
}

export function closeAssistant(){if(active)active.close();}
// النقرة الواحدة على زر «سجّل» تفتح النافذة العائمة وتبدأ الاستماع مباشرة.
export function startAssistant(){
  if(!allowed())return;
  const existing=topSheet();
  if(existing&&(!active||existing!==active.sheet)){
    if(!existing.el.classList.contains('rec-sheet')||existing.el.dataset.saving==='1')return;
    existing.close('assistant-switch');
  }
  const api=openAssistant();if(api&&api.tap)api.tap();
}
export function bindAssistantLifecycle(){
  document.addEventListener('visibilitychange',()=>{if(document.hidden)closeAssistant();});
}

// الخيارات حقيقية من محرك الهاتف. لا أصوات شبكة، ولا تنزيل داخل APK، ولا تفضيل محفوظ في الدفتر السحابي.
const VOICE_SAMPLE='هَلّا بيك! آني مُساعِد سَمْرة. بَاقي عَلَيه خمسة وعِشرين ألف دينار، وعِندك ثلاث قَناني مُمتَلِئة.';
export function openAssistantVoiceSettings(){
  if(topSheet())return;
  const speaker=createSpeaker();let closed=false, busy=false, generation=0;
  return openSheet({title:'صوت مساعد سمرة',cls:'assistant-voice-settings',
    body:'<div class="assistant-voice-head"><span class="assistant-mark">'+icon('volume')+'</span><div><b>الأصوات العربية على هاتفك</b><p>اختر الصوت الذي يعجبك واستمع إلى معاينة. الاختيار يُحفظ لهذا الجهاز فقط.</p></div></div>'+
    '<div data-as-voices class="list" aria-live="polite"><p class="faint as-voice-wait">جارٍ قراءة الأصوات…</p></div>'+
    '<p class="faint as-voice-note">تظهر الأصوات العربية المثبتة التي تعمل بلا إنترنت. لجودة أعلى، اختر محركًا أو نزّل أصواتًا من إعدادات النطق في الهاتف.</p>',
    foot:'<div class="btn-row"><button type="button" class="btn primary" data-as-preview disabled>'+icon('volume')+'جرّب الصوت</button><button type="button" class="btn" data-as-device>'+icon('device')+'إعدادات الهاتف</button></div>'+
      '<button type="button" class="btn block" data-as-refresh>'+icon('refresh')+'تحديث قائمة الأصوات</button>',
    onOpen(el){
      const list=el.querySelector('[data-as-voices]'), preview=el.querySelector('[data-as-preview]');
      const quality=q=>q>=500?'جودة عالية جدًا':q>=400?'جودة عالية':q>=300?'جودة متوسطة':q>0?'جودة أساسية':'صوت محلي';
      function render(r){
        if(closed)return;
        const voices=r.voices||[];preview.disabled=r.state!=='ready'||!voices.length;
        if(!voices.length){list.innerHTML='<div class="set-block"><b>لا توجد أصوات عربية محلية جاهزة</b><p class="faint">افتح إعدادات الهاتف وثبّت صوتًا عربيًا، ثم حدّث القائمة.</p></div>';return;}
        const selected=r.selected||'',preferred=r.preferred||'';
        const row=(id,label,sub,on)=>'<button type="button" class="as-voice-row" data-as-voice-id="'+esc(id)+'" aria-pressed="'+(on?'true':'false')+'"><span class="as-radio'+(on?' on':'')+'">'+(on?icon('check','s'):'')+'</span><span class="as-voice-description"><b>'+esc(label)+'</b><small>'+esc(sub)+'</small></span></button>';
        list.innerHTML=row('','تلقائي','أفضل صوت حسب جودة المحرك',!preferred)+voices.map((v,i)=>row(v.id,'صوت '+(i+1)+(v.country?' · '+v.country:'')+' ('+v.locale+')',quality(v.quality)+(v.id===selected?' · يُستخدم الآن':''),preferred===v.id)).join('');
      }
      async function refresh(){const n=++generation;busy=true;preview.disabled=true;const r=await speaker.refresh();if(closed||n!==generation)return;busy=false;render(r);}
      el.addEventListener('click',async e=>{
        const b=e.target.closest('[data-as-voice-id],[data-as-preview],[data-as-device],[data-as-refresh]');if(!b||closed)return;
        if(b.hasAttribute('data-as-device')){++generation;busy=false;await speaker.stop();if(closed)return;const r=await speaker.settings();if(!closed&&r.state!=='settings')toast('افتح تحويل النص إلى كلام في إعدادات الهاتف.',{ms:4500});return;}
        if(b.hasAttribute('data-as-refresh')){await speaker.stop();refresh();return;}
        if(b.hasAttribute('data-as-voice-id')){
          if(busy)return;const n=++generation;busy=true;preview.disabled=true;
          const r=await speaker.choose(b.getAttribute('data-as-voice-id'));
          if(closed||n!==generation)return;busy=false;
          if(r.state==='ready'){render(r);toast('تم اختيار الصوت',{kind:'ok'});}
          else {toast('لم يتوفر هذا الصوت الآن',{kind:'err'});refresh();}
          return;
        }
        if(busy||preview.disabled)return;
        const n=++generation;await speaker.stop();if(closed||n!==generation)return;
        preview.innerHTML=icon('stop')+'جرّب مجددًا';
        const r=await speaker.speak(VOICE_SAMPLE,()=>!closed&&n===generation);
        if(closed||n!==generation)return;
        preview.innerHTML=icon('volume')+'جرّب الصوت';
        if(r.state!=='done'&&r.state!=='stopped')toast('تعذّر تشغيل هذا الصوت. جرّب صوتًا آخر.',{kind:'err'});
      });
      refresh();
    },
    onClose(){closed=true;++generation;speaker.stop();}
  });
}
