import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import * as S from '../www/js/store.js';
import * as M from '../www/js/model.js';
import {moveBlocks, statementBlocks, draw, render} from '../www/js/receipt.js';

function luminance(hex) {
  const [r,g,b]=hex.slice(1).match(/../g).map(h=>parseInt(h,16)/255)
    .map(v=>v<=0.04045?v/12.92:((v+0.055)/1.055)**2.4);
  return 0.2126*r+0.7152*g+0.0722*b;
}

test('تباين الألوان في الوضعين الفاتح والداكن ومطابقة شاشة البدء',()=>{
  const css=readFileSync(new URL('../www/css/app.css',import.meta.url),'utf8');
  const tokens=rule=>Object.fromEntries([...rule.matchAll(/--([\w-]+):\s*(#[\da-f]{6})/gi)].map(m=>[m[1],m[2]]));
  const day=tokens(css.match(/:root\s*\{[^}]+/)[0]);
  const night={...day,...tokens(css.match(/\[data-theme=dark\]\s*\{[^}]+/)[0])};
  const native=readFileSync(new URL('../native/res/values/gas_colors.xml',import.meta.url),'utf8');
  assert.ok(native.includes('name="gas_launch">'+day.primary+'</color>'));
  for(const palette of [day,night]){
    const contrast=(ink,bg)=>{
      const a=luminance(palette[ink]),b=luminance(palette[bg]);
      assert.ok((Math.max(a,b)+0.05)/(Math.min(a,b)+0.05)>=4.5,ink+' on '+bg);
    };
    for(const bg of ['primary','primary-press']) contrast('primary-ink',bg);
    for(const fg of ['ink','ink2','ink3','accent']) for(const bg of ['surface','bg']) contrast(fg,bg);
    for(const fg of ['red','green','amber','blue','gray','accent']) contrast(fg,fg+'-bg');
  }
});

function canvas(){
  const colors=new Set(), text=[];
  const ctx={
    scale(){},measureText:s=>({width:s.length*8}),setLineDash(){},beginPath(){},moveTo(){},lineTo(){},
    fillRect(){colors.add(this.fillStyle)},stroke(){colors.add(this.strokeStyle)},
    fillText(...args){colors.add(this.fillStyle);text.push(args)}
  };
  return {setAttribute(){},getContext:()=>ctx,colors,text};
}

test('الوصل وكشف الحساب بالألوان مع بقاء الطباعة حرارية والنص والأرقام في مواضعها',async t=>{
  await S.open();
  await M.record({kind:'debt',amount:30000},{newCustomer:{name:'زبون تجريبي'}});
  const customerId=S.all('customers')[0].id;
  await M.record({kind:'payment',customerId,amount:5000});
  const previous=globalThis.document;
  t.after(()=>{if(previous===undefined) delete globalThis.document;else globalThis.document=previous;});
  globalThis.document={createElement:canvas};
  const statement=statementBlocks(customerId,'all');
  for(const spec of [...S.all('movements').map(moveBlocks),statement]){
    const digital=await draw(spec,false), print=await draw(spec,true), thermal=render(spec.blocks,{scale:1});
    for(const c of ['#FFAE20','#003F34','#FFE5AE']) assert.ok(digital.colors.has(c));
    if(spec===statement) assert.ok(digital.colors.has('#FFFAF1'));
    assert.ok(digital.text.length>0);
    for(const mono of [print,thermal]){
      assert.deepEqual(mono.colors,new Set(['#fff','#000']));
      assert.deepEqual(digital.text,mono.text);
      assert.equal(digital.height,2*mono.height);
      assert.equal(digital.width,2*mono.width);
    }
  }
});
