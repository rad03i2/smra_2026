// Widget snapshots are deliberately small. Never copy customer names, phone numbers, notes or credentials.
import {fmtNum,fmtTime,dayKey,now} from './util.js';
import {KIND} from './kinds.js';
import * as M from './model.js';
import * as S from './store.js';
import * as SY from './sync.js';

export function widgetSummary(x,s,time) {
  if(!x||s.lock)return '';
  const day=dayKey(time), t=x.today;
  const count=n=>n>=0?fmtNum(n):'—';
  const data={day,stamp:day.slice(8)+'/'+day.slice(5,7)+' · '+fmtTime(time),
    full:count(x.F), empty:count(x.E), sold:count(t.sold),
    cash:s.hideAmounts?'***':fmtNum(t.cashIn-t.cashOut),debt:s.hideAmounts?'***':count(x.debtTotal)};
  let n=0;
  for(let i=x.moves.length-1;i>=0&&n<3;i--){
    const m=x.moves[i];
    if(m.opening||m.deleted||!Object.prototype.hasOwnProperty.call(KIND,m.kind))continue;
    const d=dayKey(m.at);
    data['entry'+n++]=KIND[m.kind].label+'  ·  '+(d===day?fmtTime(m.at):d.slice(8)+'/'+d.slice(5,7));
  }
  return JSON.stringify(data);
}

export function bindWidgets(plugin,ctx,ask) {
  if(!plugin)return;
  let timer=0,last=null,pending='',expires=0;
  const gated=()=>SY.gateRequired()||SY.loading();
  const locked=()=>document.documentElement.classList.contains('locked');
  function update(){
    clearTimeout(timer);
    const s=S.getSettings();
    const summary=widgetSummary(gated()||s.lock||locked()?null:M.ix(),s,now());
    if(summary===last)return;
    last=summary;
    plugin.publish({summary}).catch(()=>{last=null;});
  }
  function dispatch(){
    if(!pending)return;
    if(gated()||Date.now()>expires){pending='';return;}
    if(locked()||document.hidden)return;
    const key=pending;pending='';
    if(key==='ask'||key==='record'||key==='sale'||key==='payment'){
      if(ctx.topSheet&&ctx.topSheet())return;
      if(key==='ask')ask();
      else ctx.run(key==='record'?'rec-voice':key);
    }else if(['home','stock','reports','customers','log'].includes(key))ctx.go(key==='home'?'#/':'#/'+key);
  }
  function take(){
    plugin.takeAction().then(r=>{
      if(r.target){pending=r.target;expires=Date.now()+60000;}
      dispatch();
    }).catch(()=>{});
  }
  function refresh(){
    clearTimeout(timer);
    if(gated()||S.getSettings().lock||locked()){update();return;}
    timer=setTimeout(update,140);
  }
  S.on(refresh);
  document.addEventListener('visibilitychange',()=>{if(document.hidden)update();else{take();refresh();}});
  const cap=window.Capacitor;
  if(cap&&cap.Plugins.App)cap.Plugins.App.addListener('resume',()=>{take();refresh();});
  const observer=new MutationObserver(()=>{if(pending)dispatch();});
  observer.observe(document.documentElement,{attributes:true,attributeFilter:['class']});
  take();refresh();
}
