// Offline checks for the exact data and model that the browser uses. Node 18+.
'use strict';
const {strict:assert}=require('node:assert');
const {gunzipSync}=require('node:zlib');
const {createHash}=require('node:crypto');
global.window=global;
require('./catalog.js');
require('./terrain.js');
require('../analysis.js');
const {regions,holdout,baseline,external,trees,size}=HydroCatalog;
const extra=[[0,0],[0,0]];
const {area,analyze,count}=LakeEngine;
const results=[],matrix=[[0,0],[0,0]],ref=[[0,0],[0,0]];
function score(raw,j){
  return trees.reduce((s,tree)=>{
    let [f,t,l,r,p]=tree[0];
    while(f>=0)[f,t,l,r,p]=tree[raw[j+f]>t?r:l];
    return s+p;
  },0)/trees.length;
}
(async()=>{
 assert.equal(HeightMaps.size,344);
 assert.deepEqual(Object.keys(HeightMaps.data).sort(),regions.map(r=>r.id).sort());
 for(const [idx,region] of regions.entries()){
   const dem=gunzipSync(Buffer.from(HeightMaps.data[region.id],'base64'));
   assert.equal(dem.length,HeightMaps.size**2*2);
   let low=Infinity,high=-Infinity;
   for(let i=0;i<dem.length;i+=2){
     const m=dem.readInt16LE(i);low=Math.min(low,m);high=Math.max(high,m);
   }
   assert(low>-11000&&low<high&&high<9000);
   require('./tiles/'+region.id+'.js');
   const raw=gunzipSync(Buffer.from(HydroRasters[idx],'base64'));
   assert.equal(createHash('sha256').update(raw).digest('hex'),region.digest);
   const c=await analyze(idx);
   const {loss,gain,valid,stable}=c.stats;
   const bins=[0,0,0,0,0];
   for(const v of c.types)bins[v]++;
   assert.deepEqual(bins,[count-valid,loss,gain,stable,valid-loss-gain-stable]);
   assert.deepEqual([loss+stable,gain+stable],region.counts);
   assert.equal(c.tiles.reduce((s,t)=>s+t.valid,0),valid);
   assert.equal(c.tiles.length,196);
   // Reconstruct the index transitions from raw bands, independent of the UI.
   for(const t of c.tiles){
     const totals=[0,0,0,0];
     for(let y=t.y;y<t.y+49;y++)for(let x=t.x;x<t.x+49;x++){
       const i=x+y*size,j=i*6,k=j+count*6;
       const paired=[4,5,6].includes(raw[j+5])&&[4,5,6].includes(raw[k+5]);
       const nd=Number(raw[j+1]>raw[j+3])-Number(raw[k+1]>raw[k+3]);
       const rf=[0,1,-1,0,0][c.types[i]];
       const cls=!paired?0:rf?(rf===nd?1:2):nd?3:0;
       assert.equal(c.evidence[i],cls);
       totals[cls]++;
     }
     const changes=t.loss+t.gain;
     assert.deepEqual(totals.slice(1),[t.agree,changes-t.agree,t.indexOnly]);
     for(let cls=1;cls<=3;cls++){
       assert.equal(!!t.examples[cls],totals[cls]>0);
       if(!totals[cls])continue;
       const i=t.examples[cls].i;
       assert.equal(c.evidence[i],cls);
       assert.equal(LakeEngine.toId(i%size,Math.floor(i/size)),t.index);
     }
     const lane=t.valid<1681?'missing':!(changes+t.indexOnly)?'observe':
       t.agree*2>=changes&&t.agree*area>=1?'check':'read';
     assert.equal(t.route.lane,lane);
     if(idx===0&&t.code==='L05')assert.deepEqual([t.agree,changes,lane],[2397,2400,'check']);
     if(idx===3&&t.code==='A02')assert.deepEqual([t.agree,changes,lane],[1,142,'read']);
   }
   for(let y=0;y<size;y++)for(let x=0;x<size;x++){
     if((Math.floor(x/48)+3*Math.floor(y/48))%5)continue;
     const j=(count+x+y*size)*6;
     if(![4,5,6].includes(raw[j+5]))continue;
     const truth=Number(raw[j+5]===6);
     (idx<3?matrix:extra)[truth][Number(score(raw,j)>.5)]++;
     if(idx<3)ref[truth][Number(raw[j+1]>raw[j+3])]++;
   }
   results.push({id:region.id,valid,loss,gain,net_km2:((gain-loss)*area).toFixed(1),priority:c.top.map(t=>t.code).join(', ')});
 }
 // Verify the four extra acquisitions separately to preserve historical metrics.
 require('./poyang-2026.js');
 require('./tiles/poyang-2026.js');
 require('../periods.js');
 const sha=b=>createHash('sha256').update(b).digest('hex');
 const frames=[gunzipSync(Buffer.from(HydroRasters[0],'base64')).subarray(count*6)];
 assert.equal(PoyangFrames.length,4);
 for(const [i,encoded] of PoyangFrames.entries()){
   const raw=gunzipSync(Buffer.from(encoded,'base64'));
   assert.equal(sha(raw),Poyang2026.scenes[i].digest);
   frames.push(raw);
 }
 PoyangPeriods.register(await analyze(0));
 const ids=[regions[0].scenes[1],...Poyang2026.scenes.map(s=>s.id)];
 assert.equal(Poyang2026.pairs.length,5);
 for(const p of Poyang2026.pairs){
   assert.deepEqual(p.scenes,p.frames.map(i=>ids[i]));
   assert.equal(sha(Buffer.concat(p.frames.map(i=>frames[i]))),p.digest);
   const c=await PoyangPeriods.get(p.period);
   assert.deepEqual(c.sums,p.counts);
   assert.equal(c.stats.valid,p.valid);
   const raw=frames[p.frames[1]];
   let n=0,tp=0,pred=0,truth=0;
   for(let y=0;y<size;y++)for(let x=0;x<size;x++){
     const j=(x+y*size)*6;
     if((Math.floor(x/48)+3*Math.floor(y/48))%5||![4,5,6].includes(raw[j+5]))continue;
     n++;
     const a=raw[j+5]===6,b=score(raw,j)>.5;
     pred+=Number(b);truth+=Number(a);tp+=Number(a&&b);
   }
   assert.equal(n,p.quality.n);
   assert.equal(+(2*tp/(pred+truth)).toFixed(6),p.quality.f1);
   results.push({id:p.period,valid:c.stats.valid,loss:c.stats.loss,gain:c.stats.gain,net_km2:((c.sums[1]-c.sums[0])*area).toFixed(1),priority:c.top.map(t=>t.code).join(', ')});
 }
 assert.deepEqual((await PoyangPeriods.get('history')).sums,regions[0].counts);
 console.table(results);
 for (const [m,result] of [[matrix,holdout],[ref,baseline],[extra,external]]){
   assert.deepEqual(m,result.matrix);
   const [[tn,fp],[fn,tp]]=m;
   assert.equal(tn+fp+fn+tp,result.n);
   assert.equal(+(2*tp/(2*tp+fp+fn)).toFixed(6),result.f1);
   assert.equal(+(tp/(tp+fp+fn)).toFixed(6),result.iou);
 }
 console.log('PASS',JSON.stringify({holdout,baseline,external}));
})().catch(e=>{console.error(e);process.exitCode=1});

