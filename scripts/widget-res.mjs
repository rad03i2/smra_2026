// Build the four native RemoteViews configurations from the same, RTL-safe primitives.
import { mkdirSync, writeFileSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
const [res, manifest] = process.argv.slice(2);
function xml(path, data) {
  mkdirSync(join(res,path.split('/')[0]),{recursive:true});
  writeFileSync(join(res,path+'.xml'),'<?xml version="1.0" encoding="utf-8"?>\n'+data+'\n');
}
const ns='xmlns:android="http://schemas.android.com/apk/res/android"';
for (const [key,color,radius] of [['panel','#FFAE20',23],['tile','#FFE5AE',14],['action','#003F34',14]]) {
  xml('drawable/gas_widget_'+key,`<shape ${ns} android:shape="rectangle"><solid android:color="${color}"/><corners android:radius="${radius}dp"/></shape>`);
}
const size=(w,h)=>`android:layout_width="${w}" android:layout_height="${h}"`;
const row=(body,h='wrap_content',attrs='')=>`<LinearLayout ${size('match_parent',h)} android:orientation="horizontal" android:gravity="center_vertical" ${attrs}>${body}</LinearLayout>`;
const text=(id,label,sp,color,attrs='',w='wrap_content',h='wrap_content')=>
  `<TextView android:id="@+id/gw_${id}" ${size(w,h)} android:text="${label}" android:textSize="${sp}sp" android:textColor="${color}" android:maxLines="1" android:ellipsize="end" android:gravity="center" ${attrs}/>`;
const flex='android:layout_weight="1"', bold='android:textStyle="bold"', ink='#003F34', secondary='#343C2C';
const action=(key,label,accent=false)=>text(key,label,14,accent?'#FFB928':ink,
  `${flex} ${bold} android:background="@drawable/gas_widget_${accent?'action':'tile'}" android:layout_margin="2dp"`,'0dp','match_parent');
const buttons=row(action('record','سجّل',true)+action('ask','اسأل')+action('sale','بيع')+action('pay','تسديد'),'42dp');
const header=(compact)=>row(`<ImageView ${size('25dp','25dp')} android:src="@mipmap/ic_launcher" android:contentDescription="وكيل الغاز"/>`+
  text('title','وكيل الغاز',compact?12:15,ink,bold+' android:layout_marginStart="5dp"')+
  (compact?'':text('stamp','',11,secondary,flex,'0dp')),'27dp');
const stat=(key,label)=>`<LinearLayout ${size('0dp','match_parent')} ${flex} android:orientation="vertical" android:gravity="center">`+
  text(key,'—',20,ink,bold+' android:autoSizeTextType="uniform" android:autoSizeMinTextSize="10sp" android:autoSizeMaxTextSize="20sp"','match_parent','25dp')+
  text(key+'_lbl',label,12,secondary,'android:includeFontPadding="false"')+'</LinearLayout>';
const stock=stat('full','ممتلئ')+stat('empty','قشر');
const providers=[
  ['Stock','المخزون',2,2,header(true)+row(stock,'0dp',flex)+text('stamp','',10,secondary,'','match_parent','17dp')],
  ['Day','موجز اليوم',4,2,header(false)+row(stock+stat('sold','بيع اليوم'),'0dp',flex)+buttons],
  ['Ledger','لوحة الوكيل',4,4,header(false)+row(stock+stat('sold','بيع اليوم'),'0dp','android:layout_weight="2.4"')+
    row(stat('cash','نقد اليوم · د.ع')+stat('debt','الديون · د.ع'),'0dp','android:layout_weight="2.4" android:background="@drawable/gas_widget_tile"')+
    text('recent','آخر الحركات',13,ink,bold+' android:layout_marginTop="6dp"','match_parent')+
    [0,1,2].map(i=>text('entry'+i,'',13,ink,flex,'match_parent','0dp')).join('')+buttons],
  ['Quick','سجّل واسأل',2,1,row(action('record','سجّل',true)+action('ask','اسأل'),'match_parent')]
];
// android.widget.Space is not supported by RemoteViews. Use only TextView, ImageView and LinearLayout.
const receivers=[];
for(const [type,label,w,h,content] of providers) {
  const name='gas_widget_'+type.toLowerCase(), quick=type==='Quick';
  xml('layout/'+name,`<LinearLayout ${ns} android:id="@+id/gw_root" ${size('match_parent','match_parent')} android:layoutDirection="rtl" android:orientation="vertical" android:background="@drawable/gas_widget_panel" android:padding="${quick?4:type==='Day'?5:8}dp">${content}</LinearLayout>`);
  xml('xml/'+name,`<appwidget-provider ${ns} android:minWidth="${w===2?110:250}dp" android:minHeight="${h===1?40:h===2?(type==='Day'?130:110):268}dp" android:targetCellWidth="${w}" android:targetCellHeight="${h}" android:resizeMode="horizontal|vertical" android:updatePeriodMillis="${type==='Day'||type==='Ledger'?1800000:0}" android:initialLayout="@layout/${name}" android:previewLayout="@layout/${name}" android:widgetCategory="${quick?'home_screen|keyguard':'@integer/gas_widget_home'}"/>`);
  receivers.push(`<receiver android:name=".GasWidget$${type}" android:label="وكيل الغاز · ${label}" android:exported="false">
    <intent-filter><action android:name="android.appwidget.action.APPWIDGET_UPDATE"/></intent-filter>
    <meta-data android:name="android.appwidget.provider" android:resource="@xml/${name}"/>
  </receiver>`);
}
// HOME_SCREEN = 1. Android 16 adds NOT_KEYGUARD = 8.
for (const [dir,flag] of [['values',1],['values-v36',9]]) xml(dir+'/gas_widget_flags',`<resources><integer name="gas_widget_home">${flag}</integer></resources>`);
let m=readFileSync(manifest,'utf8');
if(!m.includes('.GasWidget$Stock')){
  if(!m.includes('</application>')) throw Error('Missing Android application');
  m=m.replace('</application>',()=>receivers.join('\n')+'\n<activity android:name=".GasWidget$Open" android:exported="false" android:theme="@android:style/Theme.NoDisplay" android:noHistory="true" />\n</application>');
  writeFileSync(manifest,m);
}
