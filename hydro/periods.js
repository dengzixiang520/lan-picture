// The historical catalog and the original model stay intact. Load new frames on demand.
'use strict';
window.PoyangPeriods=(()=>{
 const base=HydroCatalog.regions[0];
 const choices=[{...base,period:'history',label:'历史对比 · 2020 至 2022 年'},
   ...Poyang2026.pairs.map(pair=>({...base,...pair}))];
 let history,framePromise,last;
 function register(c){
  history=c;
  history.region.period='history';
 }
 async function frames(){
  if(!framePromise)framePromise=(async()=>{
   if(!window.PoyangFrames)await new Promise((resolve,reject)=>{
     const s=document.createElement('script');
     s.src='hydro/data/tiles/poyang-2026.js';
     s.onload=()=>{s.remove();resolve()};
     s.onerror=()=>{s.remove();reject(Error('2026 影像文件缺失'))};
     document.head.append(s);
   });
   const raw=await LakeEngine.unpack(HydroRasters[0]);
   const frames=[raw.slice(LakeEngine.count*6),...await Promise.all(PoyangFrames.map(LakeEngine.unpack))];
   if(frames.length!==5||frames.some(f=>f.length!==LakeEngine.count*6))throw Error('影像文件不完整');
   delete window.PoyangFrames;
   return frames;
  })().catch(e=>{framePromise=null;throw e});
  return framePromise;
 }
 async function get(period){
  if(period==='history')return history;
  if(last?.region.period===period)return last;
  const r=choices.find(v=>v.period===period);
  if(!r||!history)throw Error('未知观测期或历史影像尚未载入');
  const files=await frames(),raw=new Uint8Array(LakeEngine.count*12);
  r.frames.forEach((id,k)=>raw.set(files[id],k*LakeEngine.count*6));
  last=await LakeEngine.analyze(0,r,raw);
  return last;
 }
 return {choices,register,get};
})();
