'use strict';
(()=>{
const $=id=>document.getElementById(id);
const all=q=>[...document.querySelectorAll(q)];
const icon=name=>'<i data-lucide="'+name+'"></i>';
const esc=s=>String(s==null?'':s).replace(/[&<>"']/g,m=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[m]));
const {createIcons,...icons}=GeoIcons;
const refresh=()=>createIcons({icons,attrs:{'stroke-width':1.55}});
const {regions,training,holdout,meters}=HydroCatalog;
const {N,area,count,block,fmt,signed,toId,date}=LakeEngine;
const Tasks=window.HydroTasks;
const lakes=[
 {name:'鄱阳湖',en:'Poyang Lake',place:'中国　江西省',lon:116.26,lat:29.15},
 {name:'洞庭湖',en:'Dongting Lake',place:'中国　湖南省',lon:112.91,lat:29.28},
 {name:'乌尔米耶湖',en:'Lake Urmia',place:'伊朗　西北部',lon:45.48,lat:37.6},
 {name:'青海湖',en:'Qinghai Lake',place:'中国　青海省',lon:100.17,lat:36.89},
 {name:'巴尔喀什湖',en:'Lake Balkhash',place:'哈萨克斯坦',lon:74.7,lat:46.45},
 {name:'加尔达湖',en:'Lake Garda',place:'意大利',lon:10.68,lat:45.6},
 {name:'图尔卡纳湖',en:'Lake Turkana',place:'肯尼亚',lon:36.2,lat:3.55},
 {name:'米德湖',en:'Lake Mead',place:'美国',lon:-114.53,lat:36.17},
 {name:'太浩湖',en:'Lake Tahoe',place:'美国',lon:-120.04,lat:39.08},
 {name:'索尔顿海',en:'Salton Sea',place:'美国',lon:-115.82,lat:33.32},
 {name:'的的喀喀湖',en:'Lake Titicaca',place:'秘鲁 / 玻利维亚',lon:-69.47,lat:-15.89},
 {name:'阿盖尔湖',en:'Lake Argyle',place:'澳大利亚',lon:128.74,lat:-16.3}
];
const ordinal=i=>String(i+1).padStart(2,'0');
const coordinates=({lat,lon})=>Math.abs(lat).toFixed(2)+'°'+(lat<0?'S':'N')+'　'+Math.abs(lon).toFixed(2)+'°'+(lon<0?'W':'E');
const db=[],notes={};
let storeOK=true;
const key='hydroscope-v1-notes';
const decisions=['确认变化','需补充影像','疑似误判'];
try{
  const read=JSON.parse(localStorage.getItem(key)||'{}');
  for(const [k,v] of Object.entries(read))if(decisions.includes(v))notes[k]=v;
}catch{storeOK=false}

let atlas,planet,relief,flight,idx=0,active='globe',mode='enhanced',selected=-1,filter='all',timer;
let zoom=1,cx=N/2,cy=N/2,split=.5,drag=null,sample=0;
let probeOpen=true,createFormKey='',creatingTask=false;
let reviewView='notes',taskStatusFilter='all',taskAssigneeFilter='all',taskRegionFilter='all';
let expandedTaskId='',returnOpenTaskId='';
let lane='top',mineOnly=false,locating=0;
// One draft per tab, operator and workflow round. Exports contain submitted feedback only.
const drafts=new Map();
function draftFor(id){
 const k='hydroscope-draft:'+id;
 if(!drafts.has(k)){
   let obj={};
   try{obj=JSON.parse(sessionStorage.getItem(k)||'{}')||{}}catch{}
   drafts.set(k,obj);
 }
 const state=drafts.get(k);
 function write(field,value){
   state[field]=value;
   try{sessionStorage.setItem(k,JSON.stringify(state))}catch{}
 }
 return {state,write,bind(el){
   if(!el)return;
   if(state[el.id]!=null)el.value=state[el.id];
   el.addEventListener('input',()=>write(el.id,el.value));
 },clear(){drafts.delete(k);try{sessionStorage.removeItem(k)}catch{}}};
}
async function mutate(action,actorId,payload){
 const apply=()=>Tasks.getPersona().id===actorId?action(payload):{ok:false,error:'身份已切换，请重新确认。'};
 try{
   return navigator.locks?await navigator.locks.request(Tasks.STORAGE_KEY,apply):apply();
 }catch{return {ok:false,error:'本机操作失败，请检查存储权限后重试。'}}
}
function runAction(action,t,persona,values){
 return mutate(payload=>action(t.taskId,payload),persona.id,{...values,version:t.history.length});
}
window.addEventListener('storage',e=>{
 if(e.key===Tasks.STORAGE_KEY&&Tasks.sync()){
   updateCount();
   if(active==='review')review();
   if(active==='compare'&&!$('createTaskForm'))renderPanel();
 }
});
const singleLayer=()=>mode==='change'||mode==='evidence';
const agreeText=t=>t.route.fraction===null?'无模型变化':pc(t.agree,t.loss+t.gain)+' 同向';
const proofNote=t=>t.route.label+'（试用规则） · 同向 '+t.agree+'/'+(t.loss+t.gain)+' 个模型变化像元，另有 '+t.indexOnly+' 个仅指数变化。'+t.route.reason;
const decisionRule='在两期共同有效的像元上，用绿光 B03 大于近红外 B08 判断指数水体（NDWI > 0）。同向占比为两种方法水陆转变方向相同的像元数除以随机森林变化像元数。有效率不足 70% 建议补图。其余网格在同向占比达到 50% 且同向面积达到 1 km² 时优先核查，有其他变化线索时转人工判读。阈值为试用设置，两种方法共用影像，同向占比不代表准确率。';
const proofLabels=['未见变化','同向变化','模型分歧','仅指数变化'];
function pixelLabel(c,i){
 return mode==='evidence'?(c.types[i]?proofLabels[c.evidence[i]]:'无效区'):c.describe(i);
}
function evidencePanel(c,t,root){
 const indexLabel=v=>v===null?'不可用':v.toFixed(3);
 const changed=t.loss+t.gain;
 const el=document.createElement('section');el.className='evidenceCard '+t.route.lane;
 const row=(k,name,n)=>'<button type="button" data-point="'+k+'" '+(n?'':'disabled')+'><span>'+name+'</span><b>'+n+(n?' ↗':'')+'</b></button>';
 el.innerHTML='<div class="proofTitle"><b>'+t.route.label+'</b><button type="button" id="seeProof">证据对照 ↗</button></div>'+
  '<div class="proofCount">'+agreeText(t)+'　·　'+t.agree+' / '+changed+' 个模型变化像元</div>'+
  (changed?'<div class="support"><i style="width:'+(100*t.route.fraction)+'%"></i></div>':'')+
  '<p>'+t.route.reason+'</p><div class="proofCases">'+row(1,'同向变化',t.agree)+row(2,'模型分歧',changed-t.agree)+row(3,'仅指数',t.indexOnly)+'</div>'+
  '<details><summary>试用分流规则与局限</summary><p>'+decisionRule+' 模型分歧表示模型检出变化、指数未变或方向相反。数字按钮定位到该类中靠近网格中心的示例像元。</p></details>';
 root.append(el);
 const nd=c.probe(sample).map(v=>indexLabel(v.ndwi));
 const caption=document.createElement('p');caption.id='proofPixel';
 caption.textContent=(c.types[sample]?proofLabels[c.evidence[sample]]:'无效区')+'　·　NDWI '+nd.join(' → ');
 el.querySelector('details').before(caption);
 $('seeProof').onclick=()=>setMode('evidence');
 el.querySelectorAll('[data-point]').forEach(b=>b.onclick=()=>{
   sample=t.examples[+b.dataset.point].i;
   cx=sample%N+.5;cy=Math.floor(sample/N)+.5;zoom=6;probeOpen=true;
   setMode('evidence');renderPanel();
 });
}
all('[data-lane]').forEach(b=>b.onclick=()=>{
 lane=b.dataset.lane;selected=-1;createFormKey='';resetMap();
 if(lane!=='top')setMode('evidence');
 renderPanel();
});

const periods=PoyangPeriods.choices;
const periodKey=()=>regions[0].period||'history';
const notePrefix=()=>periodKey()==='history'?'0_':'poyang:'+regions[0].scenes.join('+')+':';
const current=()=>db[idx], rid=(i,n)=>(i===0?notePrefix():i+'_')+n;
let pendingPeriod=null;
$('timePair').replaceChildren(...periods.map(p=>new Option(p.label,p.period)));
function syncPeriod(){
 $('seeYear').hidden=idx!==0;
 $('estimate').hidden=idx===0;
 $('seeYear').textContent=periodKey()==='year'?'切换观测期 ↗':'查看 2026 ↗';
 $('timeControls').hidden=idx!==0;
 $('timePair').value=pendingPeriod?.id||periodKey();
 $('timePair').disabled=!!pendingPeriod;
 $('timeInfo').textContent=pendingPeriod?'正在计算所选时段，当前仍显示原结果…':
   periodKey()==='history'?'可切换至 2026 年内或跨年同月对比。':
   periodKey()==='oct'?'同月相近日期对比。范围含周边水体，需结合当年水情复核。':
   '仅比较两个观测日，包含周边水体和季节性涨落。';
}
async function switchPeriod(id){
 if(pendingPeriod)return false;
 if(periodKey()===id)return true;
 const token=pendingPeriod={id},seq=locating;
 syncPeriod();
 try{
   const deadline=Date.now()+30000;
   while(!db[0]){
     if(seq!==locating)return false;
     if(Date.now()>deadline||document.body.dataset.ready==='false')throw Error('历史影像未载入');
     await wait(100);
   }
   const c=await PoyangPeriods.get(id);
   if(seq!==locating||token!==pendingPeriod)return false;
   db[0]=c;regions[0]=c.region;
   const ctx=all('.lakeBtn canvas')[0].getContext('2d');
   ctx.drawImage(c.images('enhanced')[0],12,295,501,250.5,0,0,264,132);
   select(0);updateCount();planet?.redraw();
   return true;
 }catch(e){
   console.error(e);toast('未能载入该时段，已保留原影像。请检查完整数据包。');
   return false;
 }finally{
   if(pendingPeriod===token)pendingPeriod=null;
   syncPeriod();
 }
}
$('seeYear').onclick=()=>{go('compare');switchPeriod('year')};
$('timePair').onchange=e=>switchPeriod(e.target.value);
const field=(i,n)=>notes[rid(i,n)]||'待复核';
const km=number=>fmt(number*area)+' km²';
const pc=(a,b)=>(100*a/b).toFixed(1)+'%';
const delta=pair=>signed((pair[1]-pair[0])*area);
const rate=pair=>signed(100*(pair[1]-pair[0])/pair[0])+'%';
const utmBoxOf=(region,t)=>{
  const [e,n]=region.origin;
  return [e+t.x*meters,n-t.y*meters,e+(t.x+block)*meters,n-(t.y+block)*meters];
};
const taskBadgeMeta=t=>{
  if(!t)return null;
  if(t.status==='in_progress'&&t.returnedCount>0)return {cls:'returned',label:'退回重查'};
  return {cls:t.status,label:Tasks.STATUS[t.status]?.label||t.status};
};
const isOverdue=t=>Boolean(t&&t.status!=='completed'&&t.dueAt&&t.dueAt<Tasks.todayDate(0));
const latestTileTask=(region,code)=>{
  const list=Tasks.findByTarget(region.id,region.scenes,code);
  return list.find(t=>t.status!=='completed')||list[0]||null;
};

function toast(str){
 clearTimeout(timer);$('status').textContent=str;$('status').hidden=false;
 timer=setTimeout(()=>$('status').hidden=true,3200);
}

// Role switcher (local demo personas)
function initRoleControls(){
  const sel=$('demoRole');
  sel.replaceChildren(...Tasks.PERSONAS.map(p=>new Option(p.label,p.id)));
  sel.onchange=()=>{
    const next=Tasks.setPersona(sel.value);
    syncPersonaUI();
    toast('已切换演示身份：'+next.label+'（本机演示）');
  };
  const assigneeFilter=$('taskAssigneeFilter');
  assigneeFilter.replaceChildren(new Option('全部负责人','all'),...Tasks.ASSIGNEES.map(a=>new Option(a,a)));
  assigneeFilter.onchange=()=>{taskAssigneeFilter=assigneeFilter.value;renderTasksPane()};
  const regionFilter=$('taskRegionFilter');
  regionFilter.replaceChildren(new Option('全部研究区','all'),...regions.map((r,i)=>new Option(lakes[i].name,r.id)));
  regionFilter.onchange=()=>{taskRegionFilter=regionFilter.value;renderTasksPane()};
  syncPersonaUI(false);
}

function switchPersona(id,silent=false){
  const next=Tasks.setPersona(id);
  syncPersonaUI();
  if(!silent)toast('已切换演示身份：'+next.label+'（本机演示）');
}

function switchPersonaByAssignee(name){
  const found=Tasks.PERSONAS.find(p=>p.role==='inspector'&&p.name===name);
  if(found)switchPersona(found.id);
}

function syncPersonaUI(rerender=true){
  if(rerender)mineOnly=false;
  const p=Tasks.getPersona();
  if($('demoRole'))$('demoRole').value=p.id;
  const bar=$('personaBar');
  if(bar){
    bar.innerHTML='<span class="personaLabel">'+icon('shield-check')+'本机演示身份</span>'+
      Tasks.PERSONAS.map(item=>'<button type="button" class="'+(item.id===p.id?'selected':'')+'" data-persona="'+item.id+'">'+esc(item.label)+'</button>').join('');
    bar.querySelectorAll('[data-persona]').forEach(btn=>{
      btn.onclick=()=>switchPersona(btn.dataset.persona);
    });
  }
  if(rerender){
    if(active==='compare')renderPanel();
    if(active==='review')review();
    refresh();
  }
}

function focusLake(){
 const lake=lakes[idx];planet?.focus([lake.lon,lake.lat]);
}
function select(i){
 locating++;
 idx=i;syncPeriod();lane='top';selected=-1;createFormKey='';resetMap();
 $('pixel').textContent='点击影像定位复核网格';
 const lake=lakes[i],region=regions[i];
 $('lake').textContent=lake.name;
 $('lake').classList.toggle('long',lake.name.length>=4);
 $('en').textContent=lake.en;
 $('country').lastElementChild.textContent=lake.place;
 $('net').textContent=delta(region.counts);
 $('pct').textContent=rate(region.counts);
 $('ordinal').textContent=ordinal(idx)+' / '+lakes.length;
 $('flag').firstElementChild.textContent=lake.name;
 $('flag').lastElementChild.textContent=coordinates(lake);
 $('region').value=String(i);
 $('date0').textContent=$('early').textContent=date(region.scenes[0]);
 $('date1').textContent=$('late').textContent=date(region.scenes[1]);
 const group=Math.floor(i/3);
 all('.lakeBtn').forEach((el,j)=>{el.hidden=Math.floor(j/3)!==group;el.classList.toggle('active',i===j);el.setAttribute('aria-pressed',String(i===j))});
 all('#lakeGroups button').forEach((el,g)=>{el.classList.toggle('active',g===group);el.setAttribute('aria-pressed',String(g===group))});
 if(!matchMedia('(prefers-reduced-motion:reduce)').matches){
   $('headline').animate([{opacity:.35,transform:'translateY(7px)'},{opacity:1,transform:'none'}],{duration:430,easing:'cubic-bezier(.22,1,.36,1)'});
 }
 if(!atlas?.open)focusLake();if(active==='compare')renderPanel();
}
function go(next){
 if(next!=='compare'||pendingPeriod)locating++;
 const previous=active;
 finishLanding();
 if(flight)cancelFlight();
 if(previous==='terrain'){
   relief?.stop();
   if(!atlas?.open){planet?.explore(false);focusLake()}
 }
 active=next;
 for(const page of all('.page'))page.hidden=page.id!==next;
 all('nav button').forEach(b=>b.classList.toggle('current',b.dataset.go===next));
 planet?.show(next==='globe');
 if(next==='globe'&&previous!=='globe')atlas?.sync();
 if(next==='compare'){
   renderPanel();paint();
   if(previous==='globe'&&!matchMedia('(prefers-reduced-motion:reduce)').matches){
     $('imageView').animate([{transform:'scale(.92)',opacity:.18},{transform:'scale(1)',opacity:1}],{duration:520,easing:'cubic-bezier(.22,1,.36,1)'});
     $('side').animate([{opacity:0,transform:'translateX(20px)'},{opacity:1,transform:'none'}],{duration:420,easing:'cubic-bezier(.22,1,.36,1)'});
   }
 }
 if(next==='review')review();
 document.body.classList.toggle('home',next==='globe'||next==='terrain');
 window.scrollTo(0,0);
}
lakes.forEach((lake,i)=>{
 const b=document.createElement('button');b.className='lakeBtn';b.title=lake.name;
 b.innerHTML='<canvas width="264" height="132"></canvas><span>'+ordinal(i)+'</span><b>'+lake.name+'</b>';
 b.onclick=()=>select(i);$('lakes').append(b);
 $('region').add(new Option(lake.name+'研究区',i));
});
const more=document.createElement('button');
more.id='more';more.title='下一组湖泊';more.setAttribute('aria-label',more.title);
more.innerHTML=icon('chevron-right');more.onclick=()=>select((idx-idx%3+3)%lakes.length);
$('lakes').append(more);
for(let g=0;g<Math.ceil(lakes.length/3);g++){
 const dot=document.createElement('button');
 dot.type='button';
 dot.title='第 '+(g+1)+' 组研究区（'+ordinal(g*3)+'–'+ordinal(Math.min(lakes.length-1,g*3+2))+'）';
 dot.setAttribute('aria-label',dot.title);
 dot.onclick=()=>select(g*3);
 $('lakeGroups').append(dot);
}
$('region').onchange=e=>select(Number(e.target.value));
all('[data-go]').forEach(el=>el.onclick=()=>go(el.dataset.go));
$('beacon').onclick=$('flag').onclick=()=>atlas?.choose(idx)??go('compare');
$('zoomIn').onclick=()=>planet?.zoom(1.55);
$('zoomOut').onclick=()=>planet?.zoom(1/1.55);
$('recenter').onclick=()=>atlas?.open?atlas.reset():focusLake();
$('fullscreen').onclick=async()=>{
 try{if(document.fullscreenElement)await document.exitFullscreen();else await document.documentElement.requestFullscreen()}
 catch{toast('当前浏览器未允许全屏')}
};
document.onfullscreenchange=()=>{
 const full=Boolean(document.fullscreenElement);
 $('fullscreen').innerHTML=icon(full?'minimize':'maximize');
 $('fullscreen').title=full?'退出全屏':'全屏';refresh();
};
const map=$('map'),context=map.getContext('2d'),view=$('imageView');
const clamp=(x,l,h)=>Math.max(l,Math.min(h,x));
function resetMap(){zoom=1;cx=cy=N/2;split=.5;$('split').value=50}
function bounds(){
 const size=N/zoom;
 cx=clamp(cx,size/2,N-size/2);cy=clamp(cy,size/2,N-size/2);
 return [cx-size/2,cy-size/2,size];
}
function paint(){
 if(active!=='compare'||!current()||!view.clientWidth)return;
 const w=Math.round(view.clientWidth*Math.min(2,devicePixelRatio));
 if(map.width!==w)map.width=map.height=w;
 const [x,y,size]=bounds(),pics=current().images(mode);
 context.imageSmoothingEnabled=zoom<3;
 const sw=Math.max(0,Math.min(1,split));
 context.drawImage(pics[0],x,y,size,size,0,0,w,w);
 if(!singleLayer()&&sw<1)context.drawImage(pics[1],x+sw*size,y,(1-sw)*size,size,w*sw,0,(1-sw)*w,w);
 $('separator').style.left=(sw*100)+'%';
 $('separator').hidden=$('split').hidden=$('early').hidden=$('late').hidden=singleLayer();
 $('proofKey').hidden=mode!=='evidence';
 if(mode==='evidence'&&selected>=0){
   const px=(sample%N+.5-x)*w/size,py=(Math.floor(sample/N)+.5-y)*w/size;
   context.beginPath();context.arc(px,py,8*w/view.clientWidth,0,Math.PI*2);
   context.lineWidth=4*w/view.clientWidth;context.strokeStyle='#071529';context.stroke();
   context.lineWidth=2*w/view.clientWidth;context.strokeStyle='white';context.stroke();
 }
 $('singleKey').hidden=mode!=='enhanced';$('key').hidden=mode!=='change';
 const box=$('focusBox');box.hidden=selected<0;
 if(selected>=0){
   const t=current().tiles[selected];
   box.style.cssText='left:'+((t.x-x)/size*100)+'%;top:'+((t.y-y)/size*100)+'%;width:'+block/size*100+'%;height:'+block/size*100+'%';
   box.dataset.label=t.code;
   const text=pixelLabel(current(),sample);
   $('pixel').textContent=t.code+'　'+text+'　·　列 '+(sample%N+1)+' 行 '+(Math.floor(sample/N)+1);
 }else $('pixel').textContent='点击影像定位复核网格';
 $('scale').textContent=fmt(size*meters/1000)+' km　·　'+zoom.toFixed(1)+'×';
}
function setMode(m){
 mode=m;all('[data-mode]').forEach(btn=>btn.classList.toggle('selected',btn.dataset.mode===m));paint();
}
all('[data-mode]').forEach(el=>el.onclick=()=>setMode(el.dataset.mode));
function magnify(f,dx=.5,dy=.5){
 const old=zoom;zoom=clamp(f*zoom,1,10);
 cx+=(dx-.5)*N*(1/old-1/zoom);cy+=(dy-.5)*N*(1/old-1/zoom);paint();
}
$('mapPlus').onclick=()=>magnify(1.4);
$('mapMinus').onclick=()=>magnify(1/1.4);
$('mapReset').onclick=()=>{resetMap();selected=-1;createFormKey='';renderPanel();paint()};
function cursor(e){
 const b=view.getBoundingClientRect();return [(e.clientX-b.left)/b.width,(e.clientY-b.top)/b.height];
}
function coord(e){
 const [a,b]=cursor(e),[x,y,size]=bounds();
 return [clamp(Math.floor(x+a*size),0,N-1),clamp(Math.floor(y+b*size),0,N-1)];
}
view.onwheel=e=>{e.preventDefault();magnify(Math.exp(-e.deltaY*.0013),...cursor(e))};
view.onpointerdown=e=>{
 if(!current()||e.target===$('split')||e.target.closest('button:not(#handle)'))return;
 view.setPointerCapture(e.pointerId);
 const [a,b]=cursor(e);
 drag={a,b,x:cx,y:cy,moved:false,slide:!singleLayer()&&Math.abs(split-a)*view.clientWidth<24};
};
view.onpointermove=e=>{
 if(!current())return;
 const [a,b]=cursor(e);
 if(drag){
  if(drag.slide){
    split=clamp(a,0,1);$('split').value=split*100;
  }else{
    if(Math.hypot(drag.a-a,drag.b-b)>.005)drag.moved=true;
    cx=drag.x+(drag.a-a)*N/zoom;cy=drag.y+(drag.b-b)*N/zoom;
  }
  paint();
 }
 const [x,y]=coord(e),t=current().tiles[toId(x,y)];
 $('pixel').textContent=t.code+'　'+pixelLabel(current(),x+y*N)+'　·　列 '+(x+1)+'  行 '+(y+1);
};
view.onpointerup=e=>{
 if(drag&&!drag.moved&&!drag.slide&&current()){
   const [x,y]=coord(e);
   sample=x+y*N;
   openTile(toId(x,y),false);
 }
 drag=null;
};
view.onlostpointercapture=()=>drag=null;
$('split').oninput=e=>{split=e.target.value/100;paint()};
$('handle').onkeydown=e=>{
 if(e.key==='ArrowLeft'||e.key==='ArrowRight'){split=clamp(split+(e.key==='ArrowLeft'?-.05:.05),0,1);$('split').value=split*100;paint()}
};
new ResizeObserver(paint).observe(view);

function preview(canvas,c,t){
 const pen=canvas.getContext('2d'),w=canvas.width;
 const side=block*3;
 const x=clamp(t.x-block,0,N-side),y=clamp(t.y-block,0,N-side);
 pen.drawImage(c.images('enhanced')[1],x,y,side,side,0,0,w,w);
 pen.strokeStyle='#fff4ba';pen.lineWidth=2;
 pen.strokeRect((t.x-x)/side*w,(t.y-y)/side*w,w/3,w/3);
}

// 5-band Sentinel-2 spectral profile micro-chart + RF water probability bars
function renderSpectralSvg(scores,dates){
  const labels=['B02 蓝','B03 绿','B04 红','B08 近红','B11 短波'];
  const shortLabels=['B02','B03','B04','B08','B11'];
  const v0=scores[0].bands.map(Number),v1=scores[1].bands.map(Number);
  const rawMax=Math.max(0.28,...v0,...v1);
  const yMax=Math.ceil(rawMax*20)/20;
  const W=316,H=124,padL=34,padR=14,padT=14,padB=24;
  const plotW=W-padL-padR,plotH=H-padT-padB;
  const xAt=i=>padL+plotW*(i/4);
  const yAt=v=>padT+plotH*(1-Math.min(1,Math.max(0,v/yMax)));
  const pts=arr=>arr.map((v,i)=>xAt(i).toFixed(1)+','+yAt(v).toFixed(1)).join(' ');
  const areaPts=arr=>xAt(0).toFixed(1)+','+(padT+plotH)+' '+pts(arr)+' '+xAt(4).toFixed(1)+','+(padT+plotH);
  const ticks=[0,yMax/2,yMax];
  const grid=ticks.map(v=>{
    const y=yAt(v).toFixed(1);
    return '<line x1="'+padL+'" y1="'+y+'" x2="'+(W-padR)+'" y2="'+y+'" class="specGrid"/>'+
      '<text x="'+(padL-6)+'" y="'+(Number(y)+3.5).toFixed(1)+'" class="specTick">'+v.toFixed(2)+'</text>';
  }).join('');
  const xAxis=shortLabels.map((lbl,i)=>{
    const x=xAt(i).toFixed(1);
    return '<text x="'+x+'" y="'+(H-6)+'" class="specBand" title="'+labels[i]+'">'+lbl+'</text>';
  }).join('');
  const dots=(arr,cls)=>arr.map((v,i)=>
    '<circle cx="'+xAt(i).toFixed(1)+'" cy="'+yAt(v).toFixed(1)+'" r="3" class="'+cls+'"><title>'+labels[i]+': '+v.toFixed(3)+'</title></circle>'
  ).join('');
  const scoreBars=scores.map((s,d)=>{
    const valid=s.score!=null;
    const pct=valid?(s.score*100).toFixed(1):0;
    const isWater=valid&&s.score>.5;
    return '<div class="scoreRow"><span>'+esc(dates[d])+'</span>'+
      '<div class="scoreTrack"><i class="scoreFill '+(d?'late':'early')+(isWater?' water':'')+'" style="width:'+pct+'%"></i><b class="scoreThreshold" title="0.50 水体判别阈值"></b></div>'+
      '<em class="'+(valid?(isWater?'isWater':''):'isInvalid')+'">'+(valid?s.score.toFixed(3):'无效')+'</em></div>';
  }).join('');
  return '<div class="spectralBox">'+
    '<div class="specHead"><span class="specLeg early"><i></i>'+esc(dates[0])+'</span><span class="specLeg late"><i></i>'+esc(dates[1])+'</span><span class="specUnit">量化反射率</span></div>'+
    '<svg class="specSvg" viewBox="0 0 '+W+' '+H+'" role="img" aria-label="两期五波段光谱反射率曲线">'+
      grid+
      '<polygon points="'+areaPts(v0)+'" class="specArea early"/>'+
      '<polygon points="'+areaPts(v1)+'" class="specArea late"/>'+
      '<polyline points="'+pts(v0)+'" class="specLine early"/>'+
      '<polyline points="'+pts(v1)+'" class="specLine late"/>'+
      dots(v0,'specDot early')+dots(v1,'specDot late')+
      xAxis+
    '</svg>'+
    '<div class="scoreMeter"><div class="scoreHead"><span>随机森林水体得分（11 棵树均值）</span><span>阈值 0.50</span></div>'+scoreBars+'</div>'+
    '<div class="bandTable"><div><span>波段</span>'+shortLabels.map(l=>'<b>'+l+'</b>').join('')+'</div>'+
      '<div><span>'+esc(dates[0].slice(0,4))+'</span>'+scores[0].bands.map(v=>'<i>'+v+'</i>').join('')+'</div>'+
      '<div><span>'+esc(dates[1].slice(0,4))+'</span>'+scores[1].bands.map(v=>'<i>'+v+'</i>').join('')+'</div>'+
    '</div>'+
  '</div>';
}

function renderPanel(){
 const c=current();
 $('inspect').hidden=true;
 $('tiles').replaceChildren();
 $('reviewed').textContent='';
 $('report').disabled=!c;
 if(!c){
   $('stats').innerHTML='<div class="statsSkeleton" aria-busy="true"><div class="sk skSm"></div><div class="sk skLg"></div><div class="sk skBar"></div><div class="sk skBar"></div><div class="skGrid"><div class="sk skCard"></div><div class="sk skCard"></div></div><p class="skNote">正在解压影像并逐像元推理…</p></div>';
   context.clearRect(0,0,map.width,map.height);
   return;
 }
 const [a,b]=c.sums,{loss,gain,valid}=c.stats;
 const regionTasks=Tasks.findByRegion(c.region.id,c.region.scenes);
 const activeTasks=regionTasks.filter(t=>t.status!=='completed').length;
 $('stats').innerHTML=
 '<div class="statsTop"><p>水域面积净变化</p><span class="obsBadge">'+(c.region.period&&c.region.period!=='history'?'卫星观测 · 非实时':'历史观测 · 非实时告警')+'</span></div>'+
 '<div class="big">'+delta(c.sums)+' <small>km²</small><b>'+rate(c.sums)+'</b></div>'+
 '<div class="obsDates">'+icon('clock-3')+'<span>'+c.dates[0]+' → '+c.dates[1]+'</span><em>图幅 '+c.region.scenes[0].split('_')[1]+'</em></div>'+
 [a,b].map((q,i)=>'<div class="meter"><div>'+c.dates[i]+'<strong>'+km(q)+'</strong></div><div><i style="width:'+pc(q,Math.max(a,b))+'"></i></div></div>').join('')+
 '<div class="changes"><div>水转陆<b>'+km(loss)+'</b></div><div>陆转水<b>'+km(gain)+'</b></div></div>'+
 '<p class="valid">两期共同有效像元 '+pc(valid,count)+'　·　按有效比例 ≥ 70% 筛选，再按变化面积排名'+(activeTasks?'　·　本区进行中任务 '+activeTasks+' 条':'')+'</p>';
 const bins={top:c.top,check:[],read:[]};
 for(const t of c.tiles)bins[t.route.lane]?.push(t);
 bins.check.sort((a,b)=>b.agree-a.agree);
 bins.read.sort((a,b)=>(b.loss+b.gain-b.agree+b.indexOnly)-(a.loss+a.gain-a.agree+a.indexOnly));
 const items=bins[lane];
 all('[data-lane]').forEach((b,i)=>{
   b.setAttribute('aria-pressed',String(lane===b.dataset.lane));
   b.textContent=['变化前三','优先核查 '+bins.check.length,'人工判读 '+bins.read.length][i];
 });
 $('hint').textContent=lane==='top'?'按模型变化面积排序。点选网格查看两种方法的判读依据。':
   (lane==='check'?'按同向面积排序。':'按两种方法有分歧的像元数排序。')+'同向占比不代表准确率。';
 $('reviewed').textContent=items.filter(t=>field(idx,t.index)!=='待复核').length+'/'+items.length+' 已复核';
 $('tiles').classList.toggle('scrollList',items.length>3);
 if(!items.length)$('tiles').textContent='当前研究区没有符合条件的网格。';
 for(const t of items){
   const button=document.createElement('button');
   const linked=latestTileTask(c.region,t.code);
   const badge=taskBadgeMeta(linked);
   button.className='tile'+(selected===t.index?' checked':'');
   button.innerHTML='<canvas width="92" height="92"></canvas><span><em>'+t.code+' <i class="routeTag '+t.route.lane+'">'+t.route.label+'</i>'+(badge?'<i class="tBadge '+badge.cls+'">'+badge.label+'</i>':'')+'</em><small>'+field(idx,t.index)+' · '+agreeText(t)+'</small></span><b>'+fmt(t.change)+' km²</b>'+icon('chevron-right');
   preview(button.firstChild,c,t);
   button.onclick=()=>openTile(t.index,true);
   $('tiles').append(button);
 }
 if(selected>=0)inspector(c.tiles[selected]);
 refresh();paint();
}

function openTile(n,center){
 selected=n;
 const t=current().tiles[n];
 if(center){
   zoom=t.y===0||t.y+block===N?5.2:2.45;cx=t.x+block/2;cy=t.y+block/2;split=.5;$('split').value=50;
   sample=Math.floor(cx)+Math.floor(cy)*N;
 }
 renderPanel();
 $('inspect').scrollIntoView({block:'nearest',behavior:'smooth'});
}

function openTaskInReview(taskId){
 mineOnly=false;expandedTaskId=taskId;
 returnOpenTaskId='';
 reviewView='tasks';
 taskStatusFilter='all';
 taskAssigneeFilter='all';
 taskRegionFilter='all';
 go('review');
 setTimeout(()=>{
   const el=document.querySelector('[data-task-card="'+CSS.escape(taskId)+'"]');
   el?.scrollIntoView({block:'center',behavior:'smooth'});
 },60);
}

function inspector(t){
 const c=current(),root=$('inspect'),status=field(idx,t.index);
 const show=t.valid>0;
 const validPct=pc(t.valid,block*block);
 const eligible=t.valid>=block*block*.7;
 const isTop=c.top.some(item=>item.index===t.index);
 const targetKey=Tasks.makeTargetKey(c.region.id,c.region.scenes,t.code);
 const targetTasks=Tasks.findByTarget(c.region.id,c.region.scenes,t.code);
 const activeTask=targetTasks.find(x=>x.status!=='completed')||null;
 const completedCount=targetTasks.filter(x=>x.status==='completed').length;
 const persona=Tasks.getPersona();
 const canCreate=Tasks.canAdmin(persona);
 const creation=draftFor('create:'+persona.id+':'+targetKey+':'+targetTasks.length);

 root.hidden=false;
 root.innerHTML=
 '<div class="inspectHead"><div><b>'+t.code+' 网格</b>'+(isTop?'<span class="prioTag">变化前三</span>':'')+'</div><button type="button" class="icon" id="closeInspect" title="关闭">'+icon('x')+'</button></div>'+
 '<div class="inspectMeta"><span>有效像元 '+validPct+(eligible?'（达标）':'（< 70%）')+'</span><span>变化面积 '+fmt(t.change)+' km²</span></div>'+
 '<p class="inspectSplit">水转陆 '+km(t.loss)+'　·　陆转水 '+km(t.gain)+'　·　'+c.dates[0]+' → '+c.dates[1]+'</p>';
 $('closeInspect').onclick=()=>{selected=-1;createFormKey='';renderPanel()};

 evidencePanel(c,t,root);
 const scores=c.probe(sample);
 const probe=document.createElement('details');
 probe.className='probe';
 probe.open=probeOpen;
 probe.ontoggle=()=>{probeOpen=probe.open};
 probe.innerHTML='<summary>'+icon('activity')+'<span>像元判读 · '+c.describe(sample)+'（列 '+(sample%N+1)+' 行 '+(Math.floor(sample/N)+1)+'）</span></summary>'+
   renderSpectralSvg(scores,c.dates)+
   '<p class="probeFoot">高于 0.50 判为水体；人工复核标记与巡查任务不改写模型输出。</p>';
 root.append(probe);

 const reviewLabel=document.createElement('div');
 reviewLabel.className='subLabel';
 reviewLabel.textContent='人工复核标记（独立保存）';
 root.append(reviewLabel);

 const actions=document.createElement('div');actions.className='choices';
 const items=show?decisions:['需补充影像'];
 for(const v of items){
   const b=document.createElement('button');b.type='button';b.textContent=v;
   b.classList.toggle('chosen',v===status);
   b.onclick=()=>{
     const id=rid(idx,t.index);
     if(status===v)delete notes[id];else notes[id]=v;
     try{localStorage.setItem(key,JSON.stringify(notes));storeOK=true}catch{storeOK=false}
     updateCount();renderPanel();
     toast(storeOK?(status===v?'已撤销复核标记':'标记已保存到本机'):'本机存储不可用，请导出 CSV 保存');
   };actions.append(b);
 }
 root.append(actions);

 // Inspection Task Panel
 const taskBox=document.createElement('div');
 taskBox.className='inspectTask';
 if(activeTask){
   const badge=taskBadgeMeta(activeTask);
   const overdue=isOverdue(activeTask);
   taskBox.innerHTML=
     '<div class="inspectTaskHead"><span>'+icon('list-checks')+'当前巡查任务</span><em class="demoTag">本机演示</em></div>'+
     '<div class="activeTaskCard">'+
       '<div class="activeTaskRow"><strong>'+esc(activeTask.taskId)+'</strong><span class="tBadge '+badge.cls+'">'+badge.label+'</span></div>'+
       '<p class="activeTaskMeta">负责人：'+esc(activeTask.assignee)+'　·　截止：'+esc(activeTask.dueAt)+(overdue?' <b class="overdueTag">已逾期</b>':'')+'</p>'+
       '<p class="activeTaskReq">'+esc(activeTask.requirement)+'</p>'+
       (activeTask.status==='in_progress'&&activeTask.returnedCount>0?'<p class="returnNote">'+icon('triangle-alert')+'<span>退回原因：'+esc(activeTask.lastReturnReason)+'</span></p>':'')+
       '<div class="activeTaskFoot"><button type="button" class="taskJumpBtn" id="goActiveTask">前往任务中心处理 '+icon('arrow-up-right')+'</button></div>'+
     '</div>'+
     '<p class="taskGuardHint">同一研究区两景影像下的同一网格仅允许存在 1 条未完结任务，避免重复建单。</p>';
   root.append(taskBox);
   $('goActiveTask').onclick=()=>openTaskInReview(activeTask.taskId);
 }else{
   const formOpen=createFormKey===targetKey;
   taskBox.innerHTML=
     '<div class="inspectTaskHead"><span>'+icon('list-checks')+'巡查任务派发</span><em class="demoTag">本机演示</em></div>'+
     (completedCount?'<p class="historyHint">该网格已有 '+completedCount+' 条已验收历史任务，<button type="button" class="inlineLink" id="viewGridHistory">前往任务中心查看</button>。</p>':'')+
     (!formOpen
       ?'<button type="button" class="createTaskTrigger" id="openCreateTask">'+icon('plus')+'<span>创建巡查任务</span></button>'
       :(canCreate
         ?'<form class="taskForm" id="createTaskForm" novalidate>'+
           '<div class="taskAutoBox"><div><strong>'+esc(lakes[idx].name)+' · '+t.code+'</strong><span>变化 '+fmt(t.change)+' km²</span></div><small>'+c.region.scenes.join(' / ')+'</small></div>'+
           '<div class="formRow2">'+
             '<div class="fieldBlock"><label for="taskAssignee">负责人</label><select id="taskAssignee">'+Tasks.ASSIGNEES.map(a=>'<option value="'+esc(a)+'">'+esc(a)+'</option>').join('')+'</select></div>'+
             '<div class="fieldBlock"><label for="taskDueAt">截止日期</label><input id="taskDueAt" type="date" value="'+Tasks.todayDate(7)+'" required></div>'+
           '</div>'+
           '<div class="fieldBlock"><div class="fieldLabelRow"><label for="taskReq">核查要求</label><button type="button" class="quickFillBtn" id="fillTaskReq">填入建议模板</button></div><textarea id="taskReq" rows="2" placeholder="例如：核对两期水陆边界，排查云影或浅滩混合像元影响"></textarea></div>'+
           '<p class="formErr" id="createTaskErr" role="alert" hidden></p>'+
           '<div class="formBtns"><button type="button" class="ghostBtn" id="cancelCreateTask">取消</button><button type="submit" class="primarySm" id="submitCreateTask">提交建单</button></div>'+
         '</form>'
         :'<div class="roleNotice"><p>当前身份为「'+esc(persona.label)+'」，仅管理员可创建巡查任务。</p><button type="button" class="inlineActionBtn" id="switchAdminToCreate">切换为管理员 · 林致远</button></div>'
       )
     );
   root.append(taskBox);
   const histBtn=$('viewGridHistory');
   if(histBtn)histBtn.onclick=()=>openTaskInReview(targetTasks[0].taskId);
   const openBtn=$('openCreateTask');
   if(openBtn)openBtn.onclick=()=>{createFormKey=targetKey;renderPanel();$('inspect').scrollIntoView({block:'end',behavior:'smooth'})};
   const swBtn=$('switchAdminToCreate');
   if(swBtn)swBtn.onclick=()=>switchPersona('admin_lin');
   const cancelBtn=$('cancelCreateTask');
   if(cancelBtn)cancelBtn.onclick=()=>{creation.clear();createFormKey='';renderPanel()};
   const fillBtn=$('fillTaskReq');
   if(fillBtn)fillBtn.onclick=()=>{
     $('taskReq').value=lakes[idx].name+' '+t.code+' 网格。'+proofNote(t)+' 对照自然色与五波段反射率，记录核查依据。';
creation.write('taskReq',$('taskReq').value);
     $('createTaskErr').hidden=true;
   };
   const form=$('createTaskForm');
   if(form){
     ['taskReq','taskDueAt','taskAssignee'].forEach(id=>creation.bind($(id)));
     form.onsubmit=async e=>{
       e.preventDefault();
       if(creatingTask)return;
       creatingTask=true;
       const submitBtn=$('submitCreateTask');
       submitBtn.disabled=true;
       const errEl=$('createTaskErr');
       const res=await mutate(Tasks.createTask,persona.id,{
         regionId:c.region.id,
         regionName:lakes[idx].name,
         sceneIds:c.region.scenes,
         dates:c.dates,
         tileCode:t.code,
         tileIndex:t.index,
         epsg:c.region.epsg,
         utmBox:utmBoxOf(c.region,t),
         evidence:proofNote(t)+' 样本列 '+(sample%N+1)+' 行 '+(Math.floor(sample/N)+1)+'，'+$('proofPixel').textContent,
         validPixels:t.valid,
         validRatio:t.valid/(block*block),
         changeKm2:t.change,
         lossKm2:t.loss*area,
         gainKm2:t.gain*area,
         assignee:$('taskAssignee').value,
         dueAt:$('taskDueAt').value,
         requirement:$('taskReq').value,
         actor:persona.role==='admin'?persona.name:'林致远'
       });
       creatingTask=false;
       if(!res.ok){
         submitBtn.disabled=false;
         errEl.textContent=res.error;
         errEl.hidden=false;
         if(res.code==='DUPLICATE_ACTIVE')renderPanel();
         return;
       }
       creation.clear();createFormKey='';
       updateCount();
       renderPanel();
       toast(res.saved?'已创建巡查任务 '+res.task.taskId+'（本机演示）':'任务已创建，但本机存储不可用，请尽快导出 CSV');
     };
   }
 }
}

function updateCount(){
 const notesNum=Object.keys(notes).filter(k=>k.startsWith(notePrefix())||/^[1-9]\d*_/.test(k)).length;
 const s=Tasks.summary();
 const navTotal=notesNum+s.active;
 $('reviewNum').textContent=navTotal;
 $('reviewNum').hidden=!navTotal;
 $('taskTabNum').textContent=s.active||s.total;
 $('taskTabNum').hidden=!s.total;
}

function reportTiles(c,i){
 const tasks=new Set(Tasks.findByRegion(c.region.id,c.region.scenes).map(t=>t.tileCode));
 return [...c.top,...c.tiles.filter(t=>!c.top.includes(t)&&(notes[rid(i,t.index)]||tasks.has(t.code)))];
}
function entries(){
 return db.flatMap((c,i)=>reportTiles(c,i).map(t=>({i,t,v:field(i,t.index),c})))
 .filter(({v})=>filter==='all'||(filter==='done')===(v!=='待复核'));
}

function setReviewView(next){
 reviewView=next;
 all('[data-view]').forEach(btn=>{
   const on=btn.dataset.view===next;
   btn.classList.toggle('selected',on);
   btn.setAttribute('aria-selected',String(on));
 });
 $('notesPane').hidden=next!=='notes';
 $('tasksPane').hidden=next!=='tasks';
 $('csv').hidden=next!=='notes';
 $('tasksCsv').hidden=next!=='tasks';
 $('reviewHeading').textContent=next==='tasks'?'巡查任务':'复核清单';
 review();
}
all('[data-view]').forEach(btn=>btn.onclick=()=>setReviewView(btn.dataset.view));

function review(){
 all('[data-view]').forEach(btn=>{
   const on=btn.dataset.view===reviewView;
   btn.classList.toggle('selected',on);
   btn.setAttribute('aria-selected',String(on));
 });
 $('notesPane').hidden=reviewView!=='notes';
 $('tasksPane').hidden=reviewView!=='tasks';
 $('csv').hidden=reviewView!=='notes';
 $('tasksCsv').hidden=$('eventsCsv').hidden=reviewView!=='tasks';
 $('reviewHeading').textContent=reviewView==='tasks'?'巡查任务':'复核清单';
 if(reviewView==='tasks')renderTasksPane();
 else renderNotesPane();
 refresh();
}

function renderNotesPane(){
 const rows=entries(),root=$('records');
 $('csv').disabled=!rows.length||db.filter(Boolean).length<lakes.length;
 $('csv').title=$('csv').disabled?'等待全部湖区载入或调整筛选':'';
 root.innerHTML='<div class="cols"><span>研究区 / 网格</span><span>影像日期</span><span>变化面积</span><span>复核结果</span><span>关联任务</span><span></span></div>';
 for(const {i,t,v,c} of rows){
   const linked=latestTileTask(c.region,t.code);
   const badge=taskBadgeMeta(linked);
   const b=document.createElement('button');b.className='cols';
   b.innerHTML='<span><canvas width="86" height="86"></canvas><strong>'+lakes[i].name+'</strong> '+t.code+'</span>'+
     '<span>'+c.dates.join(' → ')+'</span>'+
     '<span class="numCell">'+fmt(t.change)+' km²</span>'+
     '<span class="'+(v==='待复核'?'':'marked')+'">'+v+'</span>'+
     '<span>'+(linked?'<em class="tBadge '+badge.cls+'">'+badge.label+'</em><small class="taskIdMini">'+esc(linked.taskId)+'</small>':'<em class="mutedCell">未建单</em>')+'</span>'+
     icon('arrow-up-right');
   preview(b.querySelector('canvas'),c,t);
   b.onclick=()=>{select(i);go('compare');setMode('enhanced');openTile(t.index,true)};
   root.append(b);
 }
 if(!rows.length)root.insertAdjacentHTML('beforeend','<p class="empty">'+(db.filter(Boolean).length<lakes.length?'正在加载 12 个研究区并生成优先网格…':'该筛选条件下暂无复核记录。')+'</p>');
}

function taskRows(){
 const rows=Tasks.list({status:taskStatusFilter,assignee:taskAssigneeFilter,regionId:taskRegionFilter});
 if(!mineOnly)return rows;
 const p=Tasks.getPersona();
 return rows.filter(t=>p.role==='inspector'?t.assignee===p.name&&['pending','in_progress'].includes(t.status):t.status==='submitted');
}
$('mine').onclick=()=>{
 mineOnly=!mineOnly;taskStatusFilter=taskAssigneeFilter=taskRegionFilter='all';renderTasksPane();refresh();
};
function renderTasksPane(){
 syncPersonaUI(false);
 const s=Tasks.summary();
 const filtered=taskRows();
 $('mine').hidden=false;$('mine').setAttribute('aria-pressed',String(mineOnly));
 $('mine').textContent=mineOnly?'取消个人筛选':Tasks.getPersona().role==='inspector'?'我的待办':'待我验收';
 $('taskAssigneeFilter').value=taskAssigneeFilter;
 $('taskRegionFilter').value=taskRegionFilter;
 all('[data-tstatus]').forEach(btn=>btn.classList.toggle('selected',btn.dataset.tstatus===taskStatusFilter));
 $('tasksCsv').disabled=$('eventsCsv').disabled=!filtered.length;
 $('tasksCsv').title=filtered.length?'导出当前筛选结果（独立任务明细，不重复汇总面积）':'暂无可导出的巡查任务';

 $('taskMetrics').innerHTML=
   '<div class="mTile"><span>全部任务</span><strong>'+s.total+'</strong><small>'+(s.overdue?'逾期 '+s.overdue+' 条':'本机演示记录')+'</small></div>'+
   '<div class="mTile"><span>待处理</span><strong>'+s.pending+'</strong><small>待巡查员接单</small></div>'+
   '<div class="mTile"><span>处理中</span><strong>'+s.in_progress+'</strong><small>'+(s.returned?'含退回重查 '+s.returned+' 条':'正在对照影像核查')+'</small></div>'+
   '<div class="mTile"><span>待验收</span><strong>'+s.submitted+'</strong><small>待管理员审核</small></div>'+
   '<div class="mTile accent"><span>已完成</span><strong>'+s.completed+'</strong><small>已留痕归档</small></div>';

 const host=$('taskList');
 host.replaceChildren();
 if(!s.total){
   host.innerHTML='<div class="taskEmpty">'+icon('list-checks')+'<h3>还没有巡查任务</h3><p>在任意研究区的网格详情中点击「创建巡查任务」，即可体验从建单派发、核查反馈、退回重查到验收归档的完整闭环。</p><button type="button" class="cta" id="jumpFirstTask"><span>前往鄱阳湖 L05 创建首条任务</span><span class="ctaOrb" aria-hidden="true">'+icon('arrow-up-right')+'</span></button></div>';
   $('jumpFirstTask').onclick=()=>{
     select(0);go('compare');setMode('enhanced');
     const seq=locating,deadline=Date.now()+30000;
     const tryOpen=()=>{
       if(seq!==locating||active!=='compare'||idx!==0)return;
       if(!db[0]){
         if(Date.now()>deadline||document.body.dataset.ready==='false'){toast('影像未载入，定位已结束');return}
         setTimeout(tryOpen,120);return
       }
       const l05=db[0].tiles.find(t=>t.code==='L05')||db[0].top[0];
       if(l05){
         createFormKey=Tasks.makeTargetKey(db[0].region.id,db[0].region.scenes,l05.code);
         openTile(l05.index,true);
       }
     };
     tryOpen();
   };
   return;
 }
 if(!filtered.length){
   host.innerHTML='<div class="taskEmpty compact"><p>当前筛选条件下没有匹配的巡查任务。</p><button type="button" class="ghostBtn" id="resetTaskFilters">重置全部筛选</button></div>';
   $('resetTaskFilters').onclick=()=>{mineOnly=false;taskStatusFilter=taskAssigneeFilter=taskRegionFilter='all';renderTasksPane()};
   return;
 }
 if(!expandedTaskId||!filtered.some(t=>t.taskId===expandedTaskId))expandedTaskId=filtered[0].taskId;
 const persona=Tasks.getPersona();

 for(const t of filtered){
   const draft=draftFor(t.taskId+':'+persona.id+':'+t.history.length);
   const badge=taskBadgeMeta(t);
   const open=expandedTaskId===t.taskId;
   const overdue=isOverdue(t);
   const card=document.createElement('article');
   card.className='taskCard'+(open?' expanded':'')+(t.status==='in_progress'&&t.returnedCount>0?' hasReturn':'');
   card.dataset.taskCard=t.taskId;
   const boxText=t.utmBox.length===4?('EPSG:'+t.epsg+' · ['+t.utmBox.map(v=>v.toFixed(0)).join(', ')+']'):('EPSG:'+t.epsg);

   let workflowHtml='';
   if(t.status==='pending'){
     if(Tasks.canInspect(t,persona)){
       workflowHtml='<div class="wfBox"><div class="wfTitle">步骤：巡查员接单处理</div>'+
         '<div class="fieldBlock"><label for="startNote_'+t.taskId+'">接单说明（选填）</label><input id="startNote_'+t.taskId+'" type="text" placeholder="例如：已接单，开始对照自然色与五波段曲线核查"></div>'+
         '<div class="wfBtns"><button type="button" class="primarySm" data-action="start">'+icon('check')+'开始处理（进入处理中）</button></div></div>';
     }else{
       workflowHtml='<div class="wfBox calm"><p>当前身份为「'+esc(persona.label)+'」，该任务已指派给巡查员 <strong>'+esc(t.assignee)+'</strong>，待其开始处理。</p>'+
         '<button type="button" class="inlineActionBtn" data-switch-assignee="'+esc(t.assignee)+'">切换为巡查员 · '+esc(t.assignee)+' 接单</button></div>';
     }
   }else if(t.status==='in_progress'){
     const returnBanner=t.returnedCount>0
       ?'<div class="returnBanner">'+icon('triangle-alert')+'<div><strong>已退回重查（第 '+t.returnedCount+' 次退回）</strong><p>退回原因：'+esc(t.lastReturnReason)+'</p></div></div>':'';
     if(Tasks.canInspect(t,persona)){
       const picked=draft.state.conclusion||'';
       workflowHtml=returnBanner+'<div class="wfBox"><div class="wfTitle">'+(t.returnedCount>0?'步骤：补充说明并重新提交验收':'步骤：填报核查结论并提交验收')+'</div>'+
         '<div class="fieldBlock"><span class="fieldLabel">核查结论（必选）</span><div class="conclChoices">'+
           Tasks.CONCLUSIONS.map(cOpt=>'<button type="button" class="'+(picked===cOpt?'chosen':'')+'" data-pick-concl="'+esc(cOpt)+'">'+esc(cOpt)+'</button>').join('')+
         '</div></div>'+
         '<div class="fieldBlock"><label for="fbNote_'+t.taskId+'">核查文字说明（必填）</label><textarea id="fbNote_'+t.taskId+'" rows="3" placeholder="'+(t.returnedCount>0?'请针对管理员退回原因补充像元波段、边界或现场核查说明…':'请填写影像核对依据、异常特征或补充监测建议…')+'"></textarea></div>'+
         '<p class="formErr" data-wf-err role="alert" hidden></p>'+
         '<div class="wfBtns"><button type="button" class="primarySm" data-action="submit">'+icon('check-check')+(t.returnedCount>0?'补充提交验收':'提交核查结果')+'</button></div></div>';
     }else{
       workflowHtml=returnBanner+'<div class="wfBox calm"><p>当前身份为「'+esc(persona.label)+'」，等待巡查员 <strong>'+esc(t.assignee)+'</strong> 完成核查并提交反馈。</p>'+
         '<button type="button" class="inlineActionBtn" data-switch-assignee="'+esc(t.assignee)+'">切换为巡查员 · '+esc(t.assignee)+' 填报反馈</button></div>';
     }
   }else if(t.status==='submitted'){
     const showReturn=returnOpenTaskId===t.taskId;
     const latestSummary='<div class="submittedSummary"><div><span>巡查员最新核查结论</span><strong>'+esc(t.conclusion)+'</strong></div><p>'+esc(t.note)+'</p></div>';
     if(Tasks.canAdmin(persona)){
       workflowHtml=latestSummary+'<div class="wfBox"><div class="wfTitle">步骤：管理员审核验收</div>'+
         (!showReturn
           ?'<div class="fieldBlock"><label for="approveNote_'+t.taskId+'">验收意见（选填）</label><input id="approveNote_'+t.taskId+'" type="text" placeholder="例如：影像证据与波段判读一致，同意验收归档"></div>'+
            '<div class="wfBtns"><button type="button" class="primarySm" data-action="approve">'+icon('shield-check')+'验收通过</button><button type="button" class="dangerBtn" data-action="open-return">'+icon('undo-2')+'退回处理中</button></div>'
           :'<div class="fieldBlock"><label for="returnReason_'+t.taskId+'">退回原因（必填）</label><textarea id="returnReason_'+t.taskId+'" rows="2" placeholder="请说明需要补充核查的具体位置、波段依据或现场问题…"></textarea></div>'+
            '<p class="formErr" data-wf-err role="alert" hidden></p>'+
            '<div class="wfBtns"><button type="button" class="ghostBtn" data-action="cancel-return">返回验收</button><button type="button" class="dangerSolidBtn" data-action="confirm-return">'+icon('undo-2')+'确认退回处理中</button></div>'
         )+'</div>';
     }else{
       workflowHtml=latestSummary+'<div class="wfBox calm"><p>核查结果已提交，等待管理员验收或退回。</p>'+
         '<button type="button" class="inlineActionBtn" data-switch-admin>切换为管理员 · 林致远 审核验收</button></div>';
     }
   }else{
     workflowHtml='<div class="completedBanner">'+icon('shield-check')+'<div><strong>已验收归档（'+esc(t.completedAt)+'）</strong><p>最终核查结论：'+esc(t.conclusion)+' · 模型面积统计保持原值未改写</p></div></div>';
   }

   const timelineHtml=t.history.map((h,hi)=>
     '<li><span class="tlDot"></span><div class="tlContent">'+
       '<div class="tlTop"><strong>'+esc(h.action)+'</strong>'+(h.conclusion?'<em class="tlConcl">'+esc(h.conclusion)+'</em>':'')+'<span>'+esc(h.actor)+(h.role?' · '+esc(h.role):'')+'</span><time>'+esc(h.time)+'</time></div>'+
       '<p>'+esc(h.note)+'</p>'+
     '</div></li>'
   ).join('');

   card.innerHTML=
     '<div class="taskCardHead" role="button" tabindex="0" aria-expanded="'+open+'">'+
       '<div class="taskHeadMain">'+
         '<span class="taskCode">'+esc(t.taskId)+'</span>'+
         '<span class="tBadge '+badge.cls+'">'+badge.label+'</span>'+
         '<h3>'+esc(t.regionName)+' · '+esc(t.tileCode)+'</h3>'+
         '<span class="taskAreaChip">'+fmt(t.changeKm2)+' km²</span>'+
       '</div>'+
       '<div class="taskHeadRight">'+
         '<span class="taskAssigneeChip">负责人：'+esc(t.assignee)+'</span>'+
         '<span class="taskDueChip'+(overdue?' overdue':'')+'">'+icon('clock-3')+'截止 '+esc(t.dueAt)+(overdue?'（已逾期）':'')+'</span>'+
         '<button type="button" class="locateGridBtn" data-locate-grid title="回到原研究区该网格对比影像">'+icon('focus')+'<span>定位原网格</span></button>'+
         '<span class="expandIcon">'+icon('chevron-down')+'</span>'+
       '</div>'+
     '</div>'+
     (open
       ?'<div class="taskCardBody">'+
         '<div class="taskDetailGrid">'+
           '<div><span>两期影像编号</span><strong>'+esc(t.sceneIds.join(' / '))+'</strong></div>'+
           '<div><span>观测日期与有效像元</span><strong>'+esc((t.dates||[]).join(' → '))+' · 有效 '+(t.validRatio*100).toFixed(1)+'%</strong></div>'+
           '<div><span>网格空间范围</span><strong>'+esc(boxText)+'</strong></div>'+
           '<div><span>核查要求</span><strong>'+esc(t.requirement)+'</strong></div>'+
           (t.evidence?'<div class="taskEvidence"><span>建单时判读依据</span><strong>'+esc(t.evidence)+'</strong></div>':'')+
         '</div>'+
         workflowHtml+
         '<div class="timelineBlock"><div class="tlHeader"><span>完整处理留痕（共 '+t.history.length+' 条记录）</span><span>本机演示</span></div><ol class="taskTimeline">'+timelineHtml+'</ol></div>'+
       '</div>'
       :'');

   const head=card.querySelector('.taskCardHead');
   head.onclick=e=>{
     if(e.target.closest('[data-locate-grid]'))return;
     expandedTaskId=open?'':t.taskId;
     returnOpenTaskId='';
     renderTasksPane();refresh();
   };
   head.onkeydown=e=>{if(e.key==='Enter'||e.key===' '){e.preventDefault();head.click()}};

   card.querySelector('[data-locate-grid]').onclick=async e=>{
     e.stopPropagation();
     const rIdx=regions.findIndex(r=>r.id===t.regionId);
     if(rIdx<0){toast('未找到对应研究区');return}
     if(rIdx===0){
       const pair=periods.find(r=>Tasks.makeTargetKey(t.regionId,r.scenes,t.tileCode)===t.targetKey);
       if(pair&&!(await switchPeriod(pair.period)))return;
     }
     if(Tasks.makeTargetKey(t.regionId,regions[rIdx].scenes,t.tileCode)!==t.targetKey){toast('当前影像日期与任务不符，请载入原影像对');return}
     select(rIdx);go('compare');setMode('enhanced');
     const seq=locating,deadline=Date.now()+30000;
     const tryFocus=()=>{
       if(seq!==locating||active!=='compare'||idx!==rIdx)return;
       if(!db[rIdx]){
         if(Date.now()>deadline||document.body.dataset.ready==='false'){toast('影像未载入，定位已结束');return}
         setTimeout(tryFocus,120);return;
       }
       const tile=db[rIdx].tiles.find(cell=>cell.code===t.tileCode);
       if(tile)openTile(tile.index,true);else toast('找不到原网格。');
     };
     tryFocus();
   };

   if(open){
     card.querySelectorAll('input,textarea').forEach(el=>draft.bind(el));
     card.querySelectorAll('[data-switch-assignee]').forEach(btn=>{
       btn.onclick=()=>switchPersonaByAssignee(btn.dataset.switchAssignee);
     });
     card.querySelectorAll('[data-switch-admin]').forEach(btn=>{
       btn.onclick=()=>switchPersona('admin_lin');
     });
     card.querySelectorAll('[data-pick-concl]').forEach(btn=>{
       btn.onclick=()=>{
         draft.write('conclusion',btn.dataset.pickConcl);
         card.querySelectorAll('[data-pick-concl]').forEach(b=>b.classList.toggle('chosen',b===btn));
         const err=card.querySelector('[data-wf-err]');if(err)err.hidden=true;
       };
     });
     const startBtn=card.querySelector('[data-action="start"]');
     if(startBtn)startBtn.onclick=async()=>{
       const noteEl=$('startNote_'+t.taskId);
       const actor=persona.role==='inspector'?persona.name:t.assignee;
       const res=await runAction(Tasks.startTask,t,persona,{actor,note:noteEl?.value});
       if(!res.ok){toast(res.error);return}
       draft.clear();updateCount();renderTasksPane();refresh();
       toast('任务 '+t.taskId+' 已进入「处理中」');
     };
     const subBtn=card.querySelector('[data-action="submit"]');
     if(subBtn)subBtn.onclick=async()=>{
       const err=card.querySelector('[data-wf-err]');
       const noteEl=$('fbNote_'+t.taskId);
       const actor=persona.role==='inspector'?persona.name:t.assignee;
       const res=await runAction(Tasks.submitFeedback,t,persona,{actor,conclusion:draft.state.conclusion||'',note:noteEl?.value});
       if(!res.ok){err.textContent=res.error;err.hidden=false;return}
       draft.clear();
       updateCount();renderTasksPane();refresh();
       toast('已提交核查结论，等待管理员验收');
     };
     const appBtn=card.querySelector('[data-action="approve"]');
     if(appBtn)appBtn.onclick=async()=>{
       const noteEl=$('approveNote_'+t.taskId);
       const actor=persona.role==='admin'?persona.name:'林致远';
       const res=await runAction(Tasks.approveTask,t,persona,{actor,note:noteEl?.value});
       if(!res.ok){toast(res.error);return}
       draft.clear();returnOpenTaskId='';
       updateCount();renderTasksPane();refresh();
       toast('任务 '+t.taskId+' 已验收完成');
     };
     const openRetBtn=card.querySelector('[data-action="open-return"]');
     if(openRetBtn)openRetBtn.onclick=()=>{returnOpenTaskId=t.taskId;renderTasksPane();refresh()};
     const cancelRetBtn=card.querySelector('[data-action="cancel-return"]');
     if(cancelRetBtn)cancelRetBtn.onclick=()=>{returnOpenTaskId='';renderTasksPane();refresh()};
     const confirmRetBtn=card.querySelector('[data-action="confirm-return"]');
     if(confirmRetBtn)confirmRetBtn.onclick=async()=>{
       const err=card.querySelector('[data-wf-err]');
       const reasonEl=$('returnReason_'+t.taskId);
       const actor=persona.role==='admin'?persona.name:'林致远';
       const res=await runAction(Tasks.returnTask,t,persona,{actor,reason:reasonEl?.value});
       if(!res.ok){err.textContent=res.error;err.hidden=false;return}
       draft.clear();returnOpenTaskId='';
       updateCount();renderTasksPane();refresh();
       toast('任务 '+t.taskId+' 已退回处理中，待巡查员补充说明');
     };
   }
   host.append(card);
 }
}

all('[data-filter]').forEach(b=>b.onclick=()=>{
 filter=b.dataset.filter;all('[data-filter]').forEach(q=>q.classList.toggle('selected',q===b));review();
});
all('[data-tstatus]').forEach(b=>b.onclick=()=>{
 taskStatusFilter=b.dataset.tstatus;renderTasksPane();refresh();
});

function save(name,content,mime){
 const a=document.createElement('a');a.href=URL.createObjectURL(new Blob([content],{type:mime}));a.download=name;
 document.body.append(a);a.click();a.remove();setTimeout(()=>URL.revokeObjectURL(a.href),30000);
}

$('csv').onclick=()=>{
 const lines=['研究区,网格,早期影像,晚期影像,列起点_0基,行起点_0基,UTM_EPSG,左界米,上界米,右界米,下界米,有效像元,水转陆_km2,陆转水_km2,总变化_km2,复核标记,关联任务编号,关联任务状态,试用分流,同向像元,模型变化像元,仅指数变化像元'];
 for(const {i,t,v,c} of entries()){
   const box=utmBoxOf(c.region,t).map(val=>val.toFixed(2));
   const linked=latestTileTask(c.region,t.code);
   const badge=taskBadgeMeta(linked);
   lines.push([lakes[i].name,t.code,...c.region.scenes,t.x,t.y,c.region.epsg,...box,t.valid,(t.loss*area).toFixed(3),(t.gain*area).toFixed(3),t.change.toFixed(3),v,linked?linked.taskId:'',badge?badge.label:'',t.route.label,t.agree,t.loss+t.gain,t.indexOnly].join(','));
 }
 save('澜图-复核清单.csv','\ufeff'+lines.join('\r\n'),'text/csv;charset=utf-8');
 toast('已导出复核清单 CSV（含网格坐标与关联任务状态）');
};

$('eventsCsv').onclick=()=>{
 const rows=taskRows();if(!rows.length)return;
 save('澜图-任务流转历史.csv',Tasks.toHistoryCsv(rows),'text/csv;charset=utf-8');
 toast('已导出 '+rows.reduce((n,t)=>n+t.history.length,0)+' 条历史事件');
};
$('tasksCsv').onclick=()=>{
 const list=taskRows();
 if(!list.length){toast('当前筛选条件下暂无可导出的任务');return}
 save('澜图-巡查任务清单.csv',Tasks.toTasksCsv(list),'text/csv;charset=utf-8');
 toast('已导出 '+list.length+' 条巡查任务 CSV（独立任务明细）');
};

const modelCopy='随机森林使用蓝、绿、红、近红外和短波红外五个波段。以 Sentinel-2 场景分类图（SCL）为弱标签，筛选两期共同有效的植被、非植被和水域像元。云、阴影和其他类别均排除。';
const limits='结果仅表示固定影像范围内两个观测日的差异，包含河道等其他水体，不能代表全湖面积或长期趋势。影像分辨率、云层和季节差异会影响结果，需结合现场资料复核。';
$('report').onclick=()=>{
 const c=current(),s=c.stats,{scenes,quality}=c.region;
 const images=[...c.images('enhanced'),...c.images('change')];
 const data=reportTiles(c,idx);
 const regionTasks=Tasks.findByRegion(c.region.id,c.region.scenes);
 const taskSection=regionTasks.length
   ?'<h2>关联巡查任务与处理记录（本机演示）</h2>'+regionTasks.map(t=>{
     const badge=taskBadgeMeta(t);
     return '<div class="taskBlock"><div class="taskHead"><strong>'+esc(t.taskId)+' · '+esc(t.tileCode)+' 网格</strong><span>'+esc(badge.label)+'</span></div>'+
       '<p class="taskMeta">负责人：'+esc(t.assignee)+' ｜ 截止日期：'+esc(t.dueAt)+' ｜ 当前结论：'+esc(t.conclusion||'未提交')+' ｜ 变化面积：'+fmt(t.changeKm2)+' km²</p>'+
       '<p class="taskMeta">核查要求：'+esc(t.requirement)+'</p>'+
       (t.evidence?'<p>建单判读依据　'+esc(t.evidence)+'</p>':'')+
        '<ol class="hist">'+t.history.map(h=>'<li><b>'+esc(h.time)+'</b>　['+esc(h.action)+']　'+esc(h.actor)+(h.role?'（'+esc(h.role)+'）':'')+(h.conclusion?'　结论：'+esc(h.conclusion):'')+'<br>'+esc(h.note)+'</li>').join('')+'</ol></div>';
   }).join('')
   :'<h2>关联巡查任务与处理记录（本机演示）</h2><p>当前研究区在导出时尚未创建本机巡查任务。人工复核标记见上表。</p>';

 const html='<!doctype html><html lang="zh-CN"><meta charset="utf-8"><meta name="viewport" content="width=device-width"><title>澜图水域巡查报告</title><style>'+
 'body{font:14px/1.68 "Microsoft YaHei",sans-serif;color:#172e37;max-width:920px;padding:3vw;margin:auto;font-variant-numeric:tabular-nums}header{color:#0f6b67;font-weight:bold;padding-bottom:10px;border-bottom:2px solid #0f6b67;display:flex;justify-content:space-between;align-items:center}header span{font-size:12px;font-weight:normal;color:#4a6772}h1{font-size:26px;margin:18px 0 10px}h2{font-size:17px;margin:26px 0 10px;border-left:3px solid #13756e;padding-left:10px}figure{margin:0;text-align:center}img{width:100%;border-radius:6px}figcaption{font-size:12px;color:#46616a;margin-top:4px}section{display:grid;gap:12px;grid-template-columns:repeat(3,1fr)}table{width:100%;border-collapse:collapse}td,th{border-bottom:1px solid #dae0e3;padding:8px 4px;text-align:center;font-size:13px}th{background:#f2f7f8;color:#274650}p{color:#46616a}small{display:block;color:#5f7982;margin-top:16px}.taskBlock{border:1px solid #d4e2e6;border-radius:8px;padding:12px 16px;margin:12px 0;background:#f8fbfc;break-inside:avoid}.taskHead{display:flex;justify-content:space-between;align-items:center;margin-bottom:6px}.taskHead span{background:#e2f3f0;color:#0e5f5a;font-size:12px;font-weight:600;padding:2px 9px;border-radius:99px}.taskMeta{margin:4px 0;font-size:13px;color:#35505a}.hist{margin:10px 0 0;padding-left:20px;font-size:12.5px;color:#28414a}.hist li{margin:6px 0}tr,section{break-inside:avoid}@media print{body{font-size:12px;padding:0}}@media(max-width:550px){section{display:block}}</style>'+
 '<header><b>澜图　HydroScope　/　历史影像巡查报告</b><span>导出时间：'+esc(Tasks.nowIso())+' · 本机演示</span></header>'+
 '<h1>'+esc(lakes[idx].name)+'研究区水体变化巡查报告</h1>'+
 '<p>观测周期 '+c.dates.join(' 至 ')+'，两期共同有效像元占比 '+pc(s.valid,count)+'（有效面积 '+km(s.valid)+'）。模型估计水域面积由 '+km(c.sums[0])+' 变为 '+km(c.sums[1])+'，净变化 '+delta(c.sums)+' km²（'+rate(c.sums)+'）。本报告基于历史观测数据，不作为实时告警。</p>'+
 '<section>'+images.map((img,n)=>'<figure><img src="'+img.toDataURL('image/jpeg',.93)+'"><figcaption>'+(c.dates[n]||'变化分布')+'</figcaption></figure>').join('')+
 '</section><p>变化分布图中，橙色为水转陆 '+km(s.loss)+'，绿色为陆转水 '+km(s.gain)+'，蓝色为稳定水域，斜纹为无效区。</p>'+
 '<h2>推荐、手动标记与已建任务的网格</h2><table><tr><th>网格</th><th>有效比例</th><th>水转陆</th><th>陆转水</th><th>分流建议 / 同向占比</th><th>复核结果</th><th>关联任务</th></tr>'+
 data.map(t=>{
   const linked=latestTileTask(c.region,t.code);
   const badge=taskBadgeMeta(linked);
   return '<tr><td>'+t.code+'</td><td>'+pc(t.valid,block*block)+'</td><td>'+km(t.loss)+'</td><td>'+km(t.gain)+'</td><td>'+t.route.label+' / '+agreeText(t)+'</td><td>'+esc(field(idx,t.index))+'</td><td>'+(linked?esc(linked.taskId)+'（'+esc(badge.label)+'）':'无')+'</td></tr>';
 }).join('')+
 '</table><p>按从北到南 A–N、从西到东 01–14 划分 196 个网格（每格 49 × 49 像元），优先选取有效比例 ≥ 70% 且水陆变化总面积最大的前三格。人工标记与巡查任务记录均不会修改模型面积估计。</p>'+
 '<p>'+decisionRule+'</p>'+taskSection+
 '<h2>数据及限制</h2><p>'+modelCopy+'该区 '+c.dates[1]+' 单期留出块与 SCL 对照 F1 为 '+quality.f1.toFixed(3)+'，未用实地真值验证。'+limits+'</p>'+
 '<small>Contains modified Copernicus Sentinel data ('+[...new Set(c.dates.map(s=>s.slice(0,4)))].join(', ')+') / Earth Search　'+scenes.join('，')+'。EPSG:'+c.region.epsg+'，每像元约 '+meters.toFixed(2)+' 米，686 × 686 像元。</small></html>';
 save('澜图-'+lakes[idx].name+'-'+c.dates.join('-')+'-巡查报告.html',html,'text/html;charset=utf-8');
 toast('已导出 '+lakes[idx].name+' 巡查报告（含 '+regionTasks.length+' 条任务留痕）');
};

$('method').innerHTML='<h3>12 个研究区 · 28 景卫星观测</h3><p>取自 <a href="https://registry.opendata.aws/sentinel-2-l2a-cogs/" target="_blank" rel="noopener">Sentinel-2 L2A 公开数据 ↗</a>。每景覆盖 109.8 × 109.8 公里，读取 686 × 686 像元的概览层，同一研究区两期按同一 UTM 网格对齐。地球上的光点标示湖泊位置。地图使用 <a href="https://www.naturalearthdata.com/downloads/10m-physical-vectors/10m-lakes/" target="_blank" rel="noopener">Natural Earth</a> 的 745 条有名称的湖泊及水库记录。岸线经简化，仅供定位。球面上的图幅为近似投影，统计以原图为准。</p>'+
 '<h3>本地水体识别</h3><p>'+modelCopy+'训练样本来自鄱阳湖、洞庭湖和乌尔米耶湖，使用 2020 年的 60,000 个像元，按空间块留出不同位置，在 2022 年的 '+holdout.n.toLocaleString('en-US')+' 个像元上验证。F1 为 <b>'+holdout.f1.toFixed(3)+'</b>，IoU 为 <b>'+holdout.iou.toFixed(3)+'</b>。两项都是与 SCL 的一致性，未用现场真值验证。</p>'+
 '<p>同一验证集上，使用固定阈值 NDWI &gt; 0（绿光反射率大于近红外）的基线 F1 为 '+HydroCatalog.baseline.f1.toFixed(3)+'。基线未调参。验证块与训练块位置不重叠，研究区相同。</p><p>另 9 个研究区未参与训练。按同一规则在 2022 年抽取 '+HydroCatalog.external.n.toLocaleString('en-US')+' 个有效像元，与 SCL 对照的合并 F1 为 '+HydroCatalog.external.f1.toFixed(3)+'。各地结果见下方。</p>'+
 '<p>变化率以早期水域面积为分母。自然色展示原始观测的可见光合成，增强图用青色突出模型识别的水域。网格按水转陆与陆转水的面积之和排序，只推荐有效像元占比至少 70% 的网格。</p><p>'+limits+'</p>'+
 '<h3>巡查任务与云端演进边界</h3><p>当前巡查任务流转（建单、接单、反馈、退回重查与验收留痕）采用独立本机键 <code>hydroscope-v1-tasks</code> 运行（本机演示），与旧复核键 <code>hydroscope-v1-notes</code> 相互隔离，且不改写任何模型面积统计。任务模块已封装存储适配层，后续可无缝接入华为云 RDS / Redis 协作服务。</p>'+
 '<h3>鄱阳湖 2026 年观测</h3><p>新增 4 景 Sentinel-2C 影像，沿用原模型。年内对比受季节影响，跨年对比选取 2022 年 10 月 13 日与 2026 年 10 月 12 日。仅展示已下载的观测，未接入实时监控。下表 F1 仅反映对应晚期影像与 SCL 的单期一致性。</p>'+
 Poyang2026.scenes.map(s=>'<p><a href="https://earth-search.aws.element84.com/v1/collections/sentinel-2-l2a/items/'+s.id+'" target="_blank" rel="noopener">'+s.id+' ↗</a> · 整景云量 '+s.cloud.toFixed(3)+'%</p>').join('')+
 periods.slice(1).map(r=>'<p>'+r.label+' · 共同有效 '+pc(r.valid,count)+' · F1 '+r.quality.f1.toFixed(3)+'</p>').join('')+
 '<h3>原始 2020 至 2022 年场景与验证</h3>'+regions.map((r,i)=>'<details><summary>'+lakes[i].name+'　　 F1 '+r.quality.f1.toFixed(3)+'</summary><p>'+r.scenes.join('<br>')+'<br>EPSG:'+r.epsg+'　留出样本 '+r.quality.n+'<br>有效像元 '+r.valid+' / '+count+'</p></details>').join('')+
 '<p class="credits">Contains modified Copernicus Sentinel data (2020, 2022, 2026). 地球日景与云图来自 <a href="https://www.solarsystemscope.com/textures/" target="_blank" rel="noopener">Solar System Scope</a>（<a href="https://creativecommons.org/licenses/by/4.0/" target="_blank" rel="noopener">CC BY 4.0</a>），夜景来自 NASA / Three.js 示例。轨道为示意。</p>';
$('method').insertAdjacentHTML('beforeend','<h3>证据对照与巡查分流</h3><p>'+decisionRule+'</p><p>上面的 F1 为单期水体分类指标。双期变化检测需要单独评估，尚无现场真值。</p>');
$('method').insertAdjacentHTML('beforeend','<h3>三维地形</h3><p>来自 <a href="https://registry.opendata.aws/terrain-tiles/" target="_blank" rel="noopener">Mapzen Terrain Tiles</a>。每个图幅使用同一份静态高程，做了平滑与垂直放大。切换日期显示遥感识别的水域范围，波纹和穿云效果为示意，不能推算水深或水位。</p><p class="credits">Mapzen · USGS 3DEP, SRTM, GMTED2010 · NOAA ETOPO1 · EU-DEM (Copernicus, European Union) · Geoscience Australia © Commonwealth of Australia 2017. <a href="hydro/data/terrain-credits.txt" target="_blank">完整署名 ↗</a></p>');
$('source').onclick=()=>$('about').showModal();
$('close').onclick=()=>$('about').close();
$('about').onclick=e=>{if(e.target===$('about')){
 const r=$('about').getBoundingClientRect();
 if(e.clientX<r.left||e.clientX>r.right||e.clientY<r.top||e.clientY>r.bottom)$('about').close()
}};
window.onkeydown=e=>{
 if($('about').open||e.target.matches('select,input,textarea'))return;
 if(flight){if(e.key==='Escape')cancelFlight();return}
 if(active==='globe'){
   if(['ArrowLeft','ArrowRight'].includes(e.key)){
     const next=(idx+(e.key==='ArrowLeft'?lakes.length-1:1))%lakes.length;
     if(atlas?.open)atlas.choose(next);else select(next);
   }
   if(e.key==='Escape')atlas?.close();
   if(['+','=','-'].includes(e.key))planet?.zoom(e.key==='-'?1/1.55:1.55);
 }else if(active==='compare'){
   if(e.key==='1')setMode('enhanced');
   if(e.key==='2')setMode('rgb');
   if(e.key==='3')setMode('change');
   if(e.key==='4')setMode('evidence');
   if(e.key==='r'||e.key==='R')$('mapReset').click();
 }
 if(e.key==='Escape'&&active!=='globe')go('globe');
};
try{planet=createPlanet($('world'),$('pin'))}
catch(e){
 console.warn('WebGL unavailable',e);$('pin').hidden=true;document.body.classList.add('flat');
 $('world').style.backgroundImage='url('+PlanetAssets.day+')';
}
if(planet)atlas=createAtlas({planet,lakes,db,select,go,coordinates,delta,rate,index:()=>idx,focusLake,inspect(n){
  go('compare');setMode('enhanced');openTile(n,true);
}});
const cloud=$('descent');
let landing;
function finishLanding(){
 if(!landing)return;
 clearTimeout(landing);landing=null;cloud.hidden=true;document.body.classList.remove('diving','arrived');
}
function cancelFlight(){
 flight=null;cloud.hidden=true;document.body.classList.remove('diving');
 if(!atlas?.open){planet?.explore(false);focusLake()}
}
const wait=ms=>new Promise(resolve=>setTimeout(resolve,ms));
async function dive(){
 if(!planet||flight)return;
 const task=flight={},i=idx,r=regions[i],lake=lakes[i];
 const fast=matchMedia('(prefers-reduced-motion:reduce)').matches;
 const epoch=atlas?.open?atlas.epoch:0;
 try{
   $('flyLabel').textContent='正在准备 '+lake.name+' 三维地形';
   cloud.hidden=false;
   const start=performance.now();
   const packed=Uint8Array.from(atob(HeightMaps.data[r.id]),x=>x.charCodeAt(0));
   const dem=new Int16Array(await new Response(new Blob([packed]).stream().pipeThrough(new DecompressionStream('gzip'))).arrayBuffer());
   if(dem.length!==HeightMaps.size**2)throw Error('地形数据不完整');
   while(!db[i]&&task===flight){
     if(performance.now()-start>30000||document.body.dataset.ready==='false')throw Error('影像未能加载');
     await wait(50);
   }
   if(task!==flight)return;
   if(!relief)relief=createRelief({
    back:()=>go('globe'),
    compare(j){go('compare');setMode(j===2?'change':'enhanced');if(j!==2){split=j===1?.15:.85;$('split').value=split*100;paint()}},
    inspect(n){go('compare');setMode('enhanced');openTile(n,true)}
   });
   $('flyLabel').textContent='飞向 '+lake.name+'　 /　'+coordinates(lake);
   document.body.classList.add('diving');
   planet.explore(true);planet.fly(...r.center,72);
   if(!fast)await wait(1200);
   if(task!==flight)return;
   flight=null;go('terrain');relief.open(db[i],lake,dem,epoch);
   document.body.classList.add('arrived');
   landing=setTimeout(finishLanding,fast?0:790);
 }catch(e){
   if(flight&&flight!==task)return;
   console.error(e);cancelFlight();go('globe');toast('三维地形载入失败，请检查数据包或浏览器 WebGL 支持。');
 }
}
$('dive').onclick=$('atlasDive').onclick=dive;
$('abortFlight').onclick=cancelFlight;
const cloudImage=new Image();
cloudImage.src=PlanetAssets.cloud;
cloudImage.alt='';
cloud.prepend(cloudImage);
initRoleControls();
refresh();select(0);go('globe');updateCount();
function loadPair(i){
 return new Promise((resolve,reject)=>{
   const tag=document.createElement('script');
   tag.src='hydro/data/tiles/'+regions[i].id+'.js';
   tag.onload=()=>{tag.remove();resolve()};
   tag.onerror=()=>reject(new Error(tag.src));
   document.head.append(tag);
 });
}
async function load(){
 const queue=new Set(lakes.keys());
 while(queue.size){
   const i=queue.has(idx)?idx:queue.values().next().value;
   queue.delete(i);
   try{
     await loadPair(i);
     const c=db[i]=await LakeEngine.analyze(i);
     if(i===0)PoyangPeriods.register(c);else delete HydroRasters[i];
     const ctx=all('.lakeBtn canvas')[i].getContext('2d');
     const source=c.images('enhanced')[0],cuts=[[12,295,501],[226,210,455],[76,171,516],[125,0,561],[0,120,686],[10,180,380],[52,25,536],[0,340,440],[0,275,460],[0,0,474],[45,184,626],[115,0,445]];
     const [x,y,w]=cuts[i];
     ctx.drawImage(source,x,y,w,w/2,0,0,264,132);
     if(active==='compare'&&i===idx)renderPanel();
     if(active==='review'&&reviewView==='notes')review();
     planet?.redraw();
   }catch(e){
     console.error(e);toast(lakes[i].name+'影像未载入，请检查数据文件');
     if(idx===i)$('stats').textContent='影像解析失败，请用新版 Edge 或 Chrome 重新打开完整目录。';
   }
 }
 document.body.dataset.ready=String(db.filter(Boolean).length===lakes.length);
}
window.addEventListener('load',load,{once:true});
})();
