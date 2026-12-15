'use strict';
function createAtlas({planet,lakes,db,select,go,coordinates,delta,rate,index,focusLake,inspect}){
 const $=id=>document.getElementById(id),{regions}=HydroCatalog;
 const panel=$('atlas'),query=$('query'),list=$('results'),card=$('lakeCard');
 const canvas=$('overlay'),ctx=canvas.getContext('2d');
 const epochs=[...$('epochs').children];
 const aliases={'尔米亚湖':'乌尔米耶湖','索尔顿湖':'索尔顿海'};
 const records=lakes.map((l,i)=>({...l,i}));
 for(const l of LakeAtlas){
   const match=records.find(r=>r.i!=null&&r.name===(aliases[l.name]||l.name));
   if(match){match.rings=l.rings;match.alias=l.name}
   else records.push(l);
 }
 const rad=Math.PI/180;
 function unit(x,y){
   const a=x*rad,b=y*rad;
   return new THREE.Vector3(Math.cos(a)*Math.cos(b),Math.sin(b),Math.sin(a)*Math.cos(b));
 }
 for(const l of records){
   l.v=unit(l.lon,l.lat);
   l.query=[l.name,l.en,l.place,l.alias].join(' ').toLowerCase();
 }
 let chosen=null,epoch=0,markers=[],shapes=[],stamps=[],targets=[],lastScale=1;
 function enter(){
   if(!panel.hidden)return;
   panel.hidden=false;$('globe').classList.add('exploring');planet.explore(true);
 }
 function hideList(){list.hidden=true;query.blur()}
 function dismiss(){
   card.hidden=true;chosen=null;setEpoch(0);$('atlasTip').hidden=false;
   planet.redraw();
 }
 function close(){
   hideList();dismiss();panel.hidden=true;
   $('globe').classList.remove('exploring');planet.explore(false);focusLake();
 }
 function reset(){
   hideList();dismiss();
   const l=lakes[index()];planet.fly(l.lon,l.lat,1.05);
 }
 function results(){
   const key=query.value.toLowerCase().trim();
   const found=records.filter(l=>l.query.includes(key));
   list.replaceChildren();list.hidden=false;
   const head=document.createElement('small');
   head.textContent=key?'找到 '+found.length+' 条记录':'12 个双期研究区  ·  '+records.length+' 条地理记录';
   list.append(head);
   for(const l of found.slice(0,60)){
     const b=document.createElement('button'),hint=document.createElement('span');
     b.textContent=l.name;b.title=l.en+' '+coordinates(l);
     hint.textContent=l.i!=null?l.place+'  ·  双期':l.en===l.name?'仅定位':l.en+'  ·  仅定位';
     b.classList.toggle('sample',l.i!=null);
     b.append(hint);b.onclick=()=>choose(l);
     list.append(b);
   }
   if(found.length>60){
     const more=document.createElement('small');more.textContent='输入名称缩小范围，当前显示前 60 条';list.append(more);
   }
   list.scrollTop=0;
 }
 function find(){enter();query.value='';query.focus();results()}
 $('explore').onclick=find;
 $('back').onclick=close;
 document.querySelector('.brand').addEventListener('click',close);
 $('dismiss').onclick=reset;
 $('browse').onclick=()=>list.hidden?find():hideList();
 query.onfocus=query.oninput=results;
 query.onkeydown=e=>{
   if(e.key==='Escape')hideList();
   if(e.key==='Enter')list.querySelector('button')?.click();
 };
 document.addEventListener('pointerdown',e=>{if(!list.hidden&&!$('finder').contains(e.target))hideList()});
 function setEpoch(j){
   epoch=j;
   $('legend').classList.toggle('change',j===2);
   $('legend').innerHTML=j===2?'<span>水转陆</span><span>陆转水</span><span>稳定水域</span>':'<span>双期影像</span><span>地理位置</span>';
   epochs.forEach((b,i)=>{b.classList.toggle('on',i===j);b.setAttribute('aria-pressed',String(i===j))});
   planet.redraw();
 }
 epochs.forEach((b,j)=>b.onclick=()=>setEpoch(j));
 function choose(l,near=''){
   if(typeof l==='number')l=records[l];
   enter();hideList();query.value='';chosen=l;setEpoch(0);
   card.hidden=false;$('atlasTip').hidden=true;
   const sample=l.i!=null,r=regions[l.i];
   $('picked').textContent=l.name;
   $('kind').textContent=near||(sample?'SENTINEL-2    /    双期影像':'NATURAL EARTH    /    地理位置');
   $('where').textContent=(l.place||l.en)+'　'+coordinates(l);
   $('epochs').hidden=!sample;
   $('atlasDive').hidden=!sample;
   $('summary').textContent=sample?'研究区水域净变化  '+delta(r.counts)+' km²  ·  '+rate(r.counts):'仅收录地理信息，暂无该湖双期影像。';
   $('detail').textContent=sample?'对比卫星影像  ↗':'查看双期样本  →';
   $('detail').onclick=sample?()=>go('compare'):find;
   if(sample){
     select(l.i);
     for(let j=0;j<2;j++)epochs[j].textContent=LakeEngine.date(r.scenes[j]);
     planet.fly(...r.center,window.innerWidth<760?78:window.innerWidth<1050?48:66);
   }else{
     planet.fly(l.lon,l.lat,l.rank<2?9:23);
   }
   return true;
 }
 function pick(l,spot){
   if(l?.tile){inspect(l.tile.index);return}
   if(l){if(l!==chosen||lastScale<9)choose(l);return}
   const [lon,lat]=spot,p=unit(lon,lat);
   let nearest,max=-2;
   for(const r of records){
     const dot=p.dot(r.v);if(dot>max){max=dot;nearest=r}
   }
   const km=6371*Math.acos(Math.min(1,max));
   if(km<35){choose(nearest,'邻近湖泊  /  距标记约 '+Math.round(km)+' km');return}
   enter();hideList();chosen=null;setEpoch(0);
   card.hidden=false;$('atlasTip').hidden=true;$('epochs').hidden=true;$('atlasDive').hidden=true;
   $('kind').textContent='坐标查询   /   '+coordinates({lat,lon});
   $('picked').textContent='附近暂无收录';
   $('where').textContent='最近标记为 '+nearest.name+'，约 '+Math.round(km)+' km';
   $('summary').textContent='仅检索图鉴内的湖泊和水库。';
   $('detail').textContent='定位 '+nearest.name+'  →';
   $('detail').onclick=()=>choose(nearest);
   planet.fly(lon,lat,Math.max(3,lastScale));
 }
 function hit(x,y){
   for(const t of targets)if(t.rects.some(([a,b,c,d])=>x>=a&&x<=c&&y>=b&&y<=d))return t;
   let closest=null,best=Infinity;
   for(const m of markers){
     if(m.box&&x>=m.box[0]&&x<=m.box[2]&&y>=m.box[1]&&y<=m.box[3])return m.l;
     const d=Math.hypot(x-m.x,y-m.y);
     if(d<best&&d<(m.l.i!=null?12:7)){best=d;closest=m.l}
   }
   if(closest)return closest;
   for(const {path,l} of shapes)if(ctx.isPointInPath(path,x,y))return l;
   for(const {path,l} of stamps)if(ctx.isPointInPath(path,x,y))return l;
   return null;
 }
 function draw({w,h,cx,cy,R,scale,front,east,north,lat,lon}){
   lastScale=scale;
   const dpr=Math.min(2,devicePixelRatio);
   if(canvas.width!==Math.round(w*dpr)||canvas.height!==Math.round(h*dpr)){
     canvas.width=Math.round(w*dpr);canvas.height=Math.round(h*dpr);
   }
   ctx.setTransform(dpr,0,0,dpr,0,0);ctx.clearRect(0,0,w,h);
   const open=!panel.hidden;
   $('factor').textContent=scale.toFixed(1)+'×';
   markers=[];shapes=[];stamps=[];targets=[];
   const point=v=>[cx+R*east.dot(v),cy-R*north.dot(v)];
   const project=(x,y)=>point(unit(x,y));
   const outside=(x,y,gap=10)=>x< -gap||x>w+gap||y< -gap||y>h+gap;
   if(open&&scale>2){
     ctx.save();ctx.beginPath();ctx.arc(cx,cy,R,0,Math.PI*2);ctx.clip();
     const step=scale<5?10:scale<12?5:scale<32?2:scale<64?1:.5;
     const span=Math.min(90,Math.hypot(w,h)*42/R+step);
     const sweep=Math.min(180,span/Math.max(.05,Math.cos((Math.abs(lat)+Math.min(span,90-Math.abs(lat)))*rad)));
     const x0=Math.floor((lon-sweep)/step)*step,y0=Math.max(-90,Math.floor((lat-span)/step)*step);
     ctx.beginPath();
     function line(x,y,dx,dy,end){
       let pen=false;
       for(let j=0;j<=end;j++){
         const v=unit(x+dx*j,y+dy*j);
         if(front.dot(v)<0){pen=false;continue}
         const [a,b]=point(v);if(pen)ctx.lineTo(a,b);else ctx.moveTo(a,b);pen=true;
       }
     }
     for(let x=x0;x<lon+sweep;x+=step)line(x,y0,0,step/3,Math.ceil((Math.min(90,lat+span)-y0)*3/step));
     for(let y=y0;y<=Math.min(90,lat+span);y+=step)line(x0,y,step/3,0,Math.ceil((lon+sweep-x0)*3/step));
     ctx.strokeStyle='#b2edff20';ctx.lineWidth=.75;ctx.stroke();
     for(const l of records){
       if(!l.rings||front.dot(l.v)<0||outside(...point(l.v),R*.14))continue;
       const path=new Path2D();
       for(const ring of l.rings){
         if(!ring.points)ring.points=ring.map(([x,y])=>unit(x,y));
         for(const v of ring.points)path.lineTo(...point(v));
         path.closePath();
       }
       shapes.push({path,l});
       ctx.fillStyle=l===chosen?'#30dec596':'#2abde977';ctx.fill(path);
       ctx.strokeStyle=l===chosen?'#96ffed':'#7fddff';ctx.lineWidth=l===chosen?1.7:.85;ctx.stroke(path);
     }
     if(scale>9)for(const l of records.slice(0,lakes.length)){
       const r=regions[l.i];
       if(front.dot(l.v)<0||outside(...point(l.v),R*.03))continue;
       const corners=r.corners.map(c=>project(...c)),[a,b,,d]=corners;
       const path=new Path2D();for(const c of corners)path.lineTo(...c);path.closePath();
       stamps.push({l,path});
       const c=db[l.i],img=c?.images(l===chosen&&epoch===2?'change':'enhanced')[l===chosen?epoch%2:0];
       ctx.save();
       ctx.globalAlpha=Math.min(1,(scale-9)/9);
       ctx.shadowColor='#061523';ctx.shadowBlur=22;
       ctx.fillStyle='#081727';ctx.fill(path);ctx.shadowBlur=0;
       if(img){
         ctx.save();
         ctx.transform(b[0]-a[0],b[1]-a[1],d[0]-a[0],d[1]-a[1],...a);
         ctx.drawImage(img,0,0,1,1);
         ctx.restore();
       }
       ctx.lineWidth=1;ctx.strokeStyle='#bcfff5bb';ctx.stroke(path);
       for(const [x,y] of corners){
         ctx.strokeStyle='#99ffed';ctx.lineWidth=2;
         ctx.beginPath();ctx.moveTo(x+(x<a[0]+R*.008?8:-8),y);ctx.lineTo(x,y);
         ctx.lineTo(x,y+(y<a[1]+R*.008?8:-8));ctx.stroke();
       }
       if(l===chosen&&img&&epoch===2&&scale>26){
         const side=R*.01723/14,desktop=w>=1050;
         const hotspots=c.top.map(tile=>{
           const u=(tile.x+LakeEngine.block/2)/LakeEngine.N,v=(tile.y+LakeEngine.block/2)/LakeEngine.N;
           return {tile,x:a[0]+(b[0]-a[0])*u+(d[0]-a[0])*v,y:a[1]+(b[1]-a[1])*u+(d[1]-a[1])*v};
         }).sort((p,q)=>p.y-q.y);
         const left=Math.max(b[0],corners[2][0])+50,mid=(a[1]+d[1])/2;
         if(desktop){
           ctx.font='13px "Microsoft YaHei", sans-serif';ctx.fillStyle='#bcfff5';
           ctx.fillText('点击网格复核',left,mid-86);
         }
         hotspots.forEach(({x,y,tile},i)=>{
           const s=side*.5,rects=[[x-s,y-s,x+s,y+s]];
           ctx.strokeStyle='#020d22';ctx.lineWidth=4;ctx.strokeRect(x-s,y-s,side,side);
           ctx.strokeStyle='#ffffc5';ctx.lineWidth=1.8;ctx.strokeRect(x-s,y-s,side,side);
           if(desktop){
             const Y=mid+(i-1)*54;
             const lead=y+(i-1)*side*.73;
             ctx.beginPath();ctx.moveTo(x+s,y);ctx.lineTo(x+s+10,lead);ctx.lineTo(left-30,lead);ctx.lineTo(left,Y);
             ctx.lineWidth=1;ctx.strokeStyle='#dffffcba';ctx.stroke();
             ctx.fillStyle='#071727ec';ctx.beginPath();ctx.roundRect(left,Y-20,153,40,9);ctx.fill();
             ctx.fillStyle='#fffec7';ctx.font='bold 14px Inter, sans-serif';ctx.fillText(tile.code,left+12,Y+5);
             ctx.font='13px Inter, sans-serif';ctx.fillStyle='white';ctx.fillText(LakeEngine.fmt(tile.change)+' km²  ↗',left+55,Y+5);
             rects.push([left,Y-20,left+153,Y+20]);
           }
           targets.push({tile,rects});
         });
       }
       if(l===chosen){
         ctx.fillStyle='#c5fdf8';ctx.font='12px "Microsoft YaHei", sans-serif';
         ctx.fillText(img?l.name+'   /   '+epochs[epoch].textContent+(epoch===2&&w<1050?' · 点框复核':''):'正在识别水体…',a[0],a[1]-13);
       }
       ctx.restore();
     }
     ctx.restore();
   }
   const boxes=targets.flatMap(t=>t.rects);
   boxes.push([0,0,w,w<760?62:80]);
   if(!open&&w>925)boxes.push([cx-1.4*R,cy-.86*R,cx-.79*R,cy-.38*R]);
   if(!open){
     const [x,y]=point(records[index()].v);
     if(front.dot(records[index()].v)>0)boxes.push([x+8,y-94,x+206,y+16]);
   }
   const dots=records.slice(0,lakes.length).filter(l=>front.dot(l.v)>0).map(l=>point(l.v));
   for(const l of records){
     const sample=l.i!=null;
     if(!sample&&(!open||scale<1.4&&l.rank>0||scale<3&&l.rank>2||scale<6&&l.rank>5)&&l!==chosen)continue;
     if(!open&&l.i===index()||front.dot(l.v)<=0)continue;
     const [x,y]=point(l.v);if(outside(x,y))continue;
     if(stamps.some(s=>s.l===l&&l===chosen))continue;
     const main=sample||l===chosen;
     const color=main?'#88ffe3':'#91d8ff';
     const m={x,y,l};markers.push(m);
     ctx.beginPath();ctx.arc(x,y,main?4:2.2,0,2*Math.PI);
     ctx.fillStyle=color;ctx.shadowBlur=main?11:4;ctx.shadowColor=color;ctx.fill();ctx.shadowBlur=0;
     if(main){
       ctx.strokeStyle='#9bfff0c4';ctx.lineWidth=1;ctx.beginPath();ctx.arc(x,y,8,0,Math.PI*2);ctx.stroke();
     }
     if(!open&&w<760||!main&&scale<2.5)continue;
     ctx.font=(main?'600 13':'12')+'px "Microsoft YaHei",sans-serif';
     const width=ctx.measureText(l.name).width+16;
     const gap=main?12:7;
     const locations=[[x+gap,y-13],[x-gap-width,y-13],[x-width/2,y-39],[x-width/2,y+13],[x-8,y-39],[x-8,y+13]];
     const place=locations.find(([L,T])=>L>0&&L+width<w&&T>0&&T+26<h&&
       !boxes.some(([a,b,c,d])=>L<c+5&&L+width>a-5&&T<d+3&&T+26>b-3)&&
       !dots.some(([a,b])=>a>=L-9&&a<=L+width+9&&b>=T-9&&b<=T+35));
     if(!place)continue;
     const [L,T]=place;
     m.box=[L,T,L+width,T+26];boxes.push(m.box);
     ctx.fillStyle=main?'#041829dc':'#061525b3';
     ctx.beginPath();ctx.roundRect(L,T,width,26,6);ctx.fill();
     ctx.fillStyle=main?'#bcfff0':'#a9d8f0';ctx.fillText(l.name,L+8,T+18);
   }
   // Hit tests operate in CSS pixels, independent of the display's pixel ratio.
   ctx.resetTransform();
 }
 const api={enter,draw,hit,pick,choose,close,reset,get epoch(){return epoch},sync(){
   if(!panel.hidden&&chosen?.i!==index())choose(index());
 },get open(){return !panel.hidden}};
 planet.connect(api);return api;
}

