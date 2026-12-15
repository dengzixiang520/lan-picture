// Offline review. Run with Node 18+ next to the existing hydro directory.
// SCL is a weak reference. All scores below use the union of both change directions.
'use strict';
const assert=require('node:assert/strict');
const {gunzipSync}=require('node:zlib');
const {createHash}=require('node:crypto');
const fs=require('node:fs');
const path=require('node:path');
global.window=global;
require('../hydro/data/catalog.js');
require('../hydro/analysis.js');
const {regions}=HydroCatalog;
const {count,N,area,analyze,toId}=LakeEngine;
const names=['鄱阳湖','洞庭湖','乌尔米耶湖','青海湖','巴尔喀什湖','加尔达湖','图尔卡纳湖','米德湖','太浩湖','索尔顿海','的的喀喀湖','阿盖尔湖'];
assert.equal(regions.map(r=>r.id).join(','),'poyang,dongting,urmia,qinghai,balkhash,garda,turkana,mead,tahoe,salton,titicaca,argyle','Update the region groups before rerunning on a different dataset');
const sums=()=>Array.from({length:3},()=>[0,0,0,0]);
const groups=[sums(),sums()];
const rows=[['研究区','规则','两期有效留出像元','TN','FP','FN','TP','变化精确率','变化召回率','变化F1','原2022水体F1_独立口径']];
const grids=[['研究区','推荐网格','模型变化km²_全网格','SCL变化km²_全网格','模型变化像元','SCL变化像元','双方均标记变化像元','共同有效像元']];
function metrics(label,mats,water){
  mats.forEach(([tn,fp,fn,tp],i)=>{
    const ratio=(x,y)=>y?(x/y).toFixed(5):'';
    const method=['现有随机森林','固定NDWI阈值','随机森林及NDWI变化方向一致'][i];
    const r=[label,method,tn+fp+fn+tp,tn,fp,fn,tp,ratio(tp,tp+fp),ratio(tp,tp+fn),ratio(2*tp,2*tp+fp+fn),i?'':water];
    rows.push(r);
    if(!i||label.startsWith('合并'))console.log(r.join(' '));
  });
}
(async()=>{
 for(const [i,region] of regions.entries()){
   require('../hydro/data/tiles/'+region.id+'.js');
   const raw=gunzipSync(Buffer.from(HydroRasters[i],'base64'));
   assert.equal(createHash('sha256').update(raw).digest('hex'),region.digest);
   const c=await analyze(i),m=sums(),g=groups[+(i>=3)];
   const ref=new Uint32Array(c.tiles.length),common=new Uint32Array(c.tiles.length);
   for(let j=0;j<count;j++){
     if(!c.types[j])continue;
     const x=j%N,y=Math.floor(j/N),a=j*6,b=(j+count)*6;
     const truth=(raw[a+5]===6)!==(raw[b+5]===6);
     const rf=c.types[j]===1||c.types[j]===2;
     if(truth){ref[toId(x,y)]++;if(rf)common[toId(x,y)]++}
     if((Math.floor(x/48)+3*Math.floor(y/48))%5)continue;
     // Same threshold as the project baseline: green > NIR.
     const before=raw[a+1]>raw[a+3],after=raw[b+1]>raw[b+3];
     const nd=before!==after;
     const agree=nd&&rf&&before===(c.types[j]===1);
     for(const [k,pred] of [rf,nd,agree].entries()){
       const code=Number(truth)*2+Number(pred);
       m[k][code]++; g[k][code]++;
     }
   }
   for(const t of c.top){
     grids.push([names[i],t.code,t.change.toFixed(3),(ref[t.index]*area).toFixed(3),t.loss+t.gain,ref[t.index],common[t.index],t.valid]);
   }
   metrics(names[i],m,region.quality.f1);
 }
 metrics('合并原三地',groups[0],HydroCatalog.holdout.f1);
 metrics('合并新增九地',groups[1],HydroCatalog.external.f1);
 if(process.argv.includes('--csv')){
   for(const [name,lines] of [['change-metrics',rows],['priority-grids',grids]]){
     fs.writeFileSync(path.join(__dirname,name+'.csv'),'\ufeff'+lines.map(r=>r.join(',')).join('\r\n')+'\r\n','utf8');
   }
 }
})().catch(e=>{console.error(e);process.exitCode=1});

