'use strict';
(()=>{
const $=id=>document.getElementById(id);
const {regions}=HydroCatalog,{N,count,area,signed,date,fmt,canvas}=LakeEngine;
const lakes=[
 ['鄱阳湖','Poyang Lake','中国　江西省'],['洞庭湖','Dongting Lake','中国　湖南省'],
 ['乌尔米耶湖','Lake Urmia','伊朗　西北部'],['青海湖','Qinghai Lake','中国　青海省'],
 ['巴尔喀什湖','Lake Balkhash','哈萨克斯坦'],['加尔达湖','Lake Garda','意大利'],
 ['图尔卡纳湖','Lake Turkana','肯尼亚'],['米德湖','Lake Mead','美国'],
 ['太浩湖','Lake Tahoe','美国'],['索尔顿海','Salton Sea','美国'],
 ['的的喀喀湖','Lake Titicaca','秘鲁 / 玻利维亚'],['阿盖尔湖','Lake Argyle','澳大利亚']
];
const tabs=[...document.querySelectorAll('nav button')],modes=[...$('choice').children];
const art=$('art'),pen=art.getContext('2d'),db=[],inflight=[],cards=[];
const net=i=>(regions[i].counts[1]-regions[i].counts[0])*area;
const num=i=>String(i+1).padStart(2,'0');
let scene=0,idx=0,epoch=0,layout,paintKey='',filling=false;
function centerWater(c){
 // Use robust water extents instead of the scene's center to avoid cropping edge lakes.
 const xs=new Uint32Array(N),ys=new Uint32Array(N);
 let total=0;
 for(let j=0;j<count;j++){
   const t=c.describe(j);
   if(t==='水转陆'||t==='稳定水域'||t==='陆转水'){
     xs[j%N]++;ys[Math.floor(j/N)]++;total++;
   }
 }
 const quantile=(bins,p)=>{
   let k=0;
   for(let j=0;j<N;j++)if((k+=bins[j])>=total*p)return j/N;
   return .5;
 };
 const axis=bins=>(quantile(bins,.1)+quantile(bins,.9))*.5;
 return [axis(xs),axis(ys)];
}
function load(i){
 if(inflight[i])return inflight[i];
 inflight[i]=new Promise((ok,fail)=>{
   const tag=document.createElement('script');
   tag.src='hydro/data/tiles/'+regions[i].id+'.js';
   tag.onload=ok;tag.onerror=()=>fail(Error('缺少影像文件'));document.head.append(tag);
 }).then(async()=>{
   const c=await LakeEngine.analyze(i);
   delete HydroRasters[i];
   db[i]=c;
   c.center=centerWater(c);
   const sy=Math.max(0,Math.min(N-511,Math.round(c.center[1]*N-235)));
   cards[i].querySelector('canvas').getContext('2d').drawImage(c.images('enhanced')[0],0,sy,N,511,0,0,416,310);
   return c;
 });
 return inflight[i];
}
// The masks are taken from the model's two-date valid pixels. Smoothed distance bands
// are decorative only. All displayed statistics use the original unfiltered output.
function field(c,late){
 const mask=canvas(),buf=mask.getContext('2d'),im=buf.createImageData(N,N);
 for(let i=0;i<count;i++){
   const t=c.describe(i);
   im.data[4*i+3]=(t==='稳定水域'||t===(late?'陆转水':'水转陆'))?255:0;
 }
 buf.putImageData(im,0,0);
 const blur=canvas().getContext('2d');
 blur.filter='blur(1.4px)';blur.drawImage(mask,0,0);
 const pixels=blur.getImageData(0,0,N,N).data;
 const dist=new Float32Array(count),inland=new Uint8Array(count);
 for(let i=0;i<count;i++){
   const a=pixels[i*4+3];inland[i]=a>=128;dist[i]=Math.abs(a-127.5)<47?Math.abs(a-127.5)/65:1000;
 }
 for(let i=N+1;i<count;i++){
   dist[i]=Math.min(dist[i],dist[i-1]+1,dist[i-N]+1,dist[i-N-1]+1.414,dist[i-N+1]+1.414);
 }
 for(let i=count-N-2;i>=0;i--){
   dist[i]=Math.min(dist[i],dist[i+1]+1,dist[i+N]+1,dist[i+N+1]+1.414,dist[i+N-1]+1.414);
 }
 return {dist,inland};
}
function drawPlate(c){
 if(!c.fields)c.fields=[field(c,false),field(c,true)];
 const [past,now]=c.fields,bg=c.images('enhanced')[0].getContext('2d').getImageData(0,0,N,N).data;
 const im=pen.createImageData(N,N),col=im.data;
 for(let i=0;i<count;i++){
   const j=4*i,a=epoch===2?150:past.dist[i],b=epoch===1?150:now.dist[i];
   const old=epoch!==2&&past.inland[i],wet=epoch!==1&&now.inland[i];
   const d=Math.min(a,b),ring=Math.abs((d+4.5)%9-4.5);
   const noise=(bg[j+1]-83)*.14+((i*317%253)/253-.5)*7;
   const light=(Math.max(0,1-ring*1.3)*38+32*Math.exp(-d/8))*Math.exp(-d/85)+noise;
   const rust=old&&!wet&&epoch===0;
   const first=Math.exp(-a*1.34),second=Math.exp(-b*1.15);
   const glow=Math.exp(-b*.18);
   col[j]=(wet?8:old?51:5)+light*.45+first*251+second*111;
   col[j+1]=(wet?113:old?65:28)+light+first*136+second*168+glow*47;
   col[j+2]=(wet?145:old?70:41)+light+first*49+second*101+glow*36;
   if(rust&&((i%N+Math.floor(i/N))%6===0))col[j]+=22;
   col[j+3]=255;
 }
 pen.putImageData(im,0,0);
}
function swipe(){
 if(scene!==1||!db[idx]||!layout)return;
 const split=Number($('swipe').value)/1000;
 const [x,y,w,s]=layout;
 const cut=Math.max(0,Math.min(N,(x+split*w-y)*N/s));
 const pair=db[idx].images('enhanced');
 pen.drawImage(pair[0],0,0);
 if(cut<N)pen.drawImage(pair[1],cut,0,N-cut,N,cut,0,N-cut,N);
 $('handle').style.left=(100*split)+'%';
}
function resize(){
 if(scene===2)return;
 const w=$('stage').clientWidth,h=$('stage').clientHeight,m=w<=760;
 const [u,v]=db[idx]?.center||[.5,.5];
 const side=m?Math.max(w*1.13,h*.61):Math.max(h*1.13,w*.76);
 const x=m?0:Math.round(w*.37);
 const y=m?Math.min(0,Math.max(w-side,w*.5-side*u)):Math.max(w-side*1.02,Math.min(w*.32,w*.67-side*u));
 const top=Math.round(m?Math.min(99,Math.max(h*.63-side,h*.355-side*v)):Math.min(80,Math.max(h*.92-side,h*.51-side*v)));
 art.style.cssText='width:'+side+'px;height:'+side+'px;top:'+top+'px;left:'+y+'px';
 $('scan').style.cssText='left:'+x+'px;right:0;top:'+(m?115:90)+'px;bottom:'+(m?Math.min(345,h*.395):120)+'px';
 layout=[x,y,w-x,side];
 swipe();
}
function refresh(){
 if(scene===2)return;
 const i=idx,r=regions[i],dates=r.scenes.map(date);
 $('title').textContent=lakes[i][0];$('title').classList.toggle('long',lakes[i][0].length>3);
 $('latin').textContent=lakes[i][1];$('place').textContent=lakes[i][2];
 $('number').textContent=' / '+num(i);$('count').textContent=num(i)+' / 12';
 $('net').textContent=signed(net(i));$('rate').textContent=signed(net(i)*100/(area*r.counts[0]))+'%';
 $('mini').innerHTML=dates.map((d,j)=>'<span>'+d+(scene?'　'+fmt(area*r.counts[j])+' km²':'')+'</span>').join('');
 $('a').textContent=dates[0];$('b').textContent=dates[1];
 $('note').textContent=['双期水域轮廓','早期水域轮廓','晚期水域轮廓'][epoch]+'　/　'+r.scenes[0].split('_')[1];
 $('jump').innerHTML=(scene?'查看岸线叠影':'拖动对比影像')+' <span>↗</span>';
 modes.forEach((b,j)=>b.setAttribute('aria-pressed',j===epoch));
 $('caption').textContent=scene?'左右拖动白线 · 水体增强影像':'岸线经平滑处理 · 等距纹理不表示水深';
 const key=[scene,i,epoch].join('-');
 if(key===paintKey){resize();return}
 if(!db[i]){
   $('loading').hidden=false;$('loading').textContent='正在提取水域轮廓…';art.hidden=true;
   load(i).then(()=>{if(idx===i)refresh()}).catch(()=>{$('loading').textContent='无法读取数据，请检查本地影像包'});return;
 }
 paintKey=key;
 art.hidden=false;$('loading').hidden=true;
 resize();if(!scene)drawPlate(db[i]);
 if(!matchMedia('(prefers-reduced-motion:reduce)').matches)art.animate([{opacity:.4},{opacity:1}],{duration:460});
}
function switchScene(n){
 scene=n;document.body.dataset.scene=n;tabs.forEach((b,j)=>b.setAttribute('aria-pressed',j===n));
 $('stage').hidden=n===2;$('wall').hidden=n!==2;
 if(n===2){$('caption').textContent='每幅覆盖 109.8 × 109.8 km · 各地观测日不同';fill()}
 else refresh();
 window.scrollTo(0,0);
}
async function fill(){
 if(filling)return;filling=true;
 for(const el of $('tiles').children){
   try{await load(+el.dataset.i)}catch{el.querySelector('small').textContent='载入失败'}
 }
}
function choose(i){idx=(i+lakes.length)%lakes.length;epoch=0;$('swipe').value=530;paintKey='';if(scene===2)switchScene(0);else refresh()}
lakes.forEach(([name],i)=>{
 const b=document.createElement('button');cards.push(b);b.className='tile';b.dataset.i=i;
 b.innerHTML='<canvas width="416" height="310"></canvas><small>'+num(i)+'</small><div><strong>'+name+'</strong><span class="'+(net(i)<0?'minus':'')+'">'+signed(net(i))+' km²</span></div>';
 b.onclick=()=>choose(i);$('tiles').append(b);
});
$('sort').onchange=()=>{
 const rank={original:i=>i,amount:i=>-Math.abs(net(i)),loss:net,gain:i=>-net(i)}[$('sort').value];
 $('tiles').replaceChildren(...[...cards].sort((a,b)=>rank(+a.dataset.i)-rank(+b.dataset.i)));
};
art.width=art.height=N;
tabs.forEach((b,i)=>b.onclick=()=>switchScene(i));
modes.forEach((b,i)=>b.onclick=()=>{epoch=i;refresh()});
$('swipe').oninput=swipe;
$('jump').onclick=()=>switchScene(scene===0?1:0);
$('prev').onclick=()=>choose(idx-1);$('next').onclick=()=>choose(idx+1);
window.addEventListener('keydown',e=>{
 if(scene===2||e.target.tagName==='INPUT')return;
 if(e.key==='ArrowRight')choose(idx+1);
 if(e.key==='ArrowLeft')choose(idx-1);
});
window.addEventListener('resize',resize);switchScene(0);
})();
