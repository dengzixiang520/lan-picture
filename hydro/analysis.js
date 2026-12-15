'use strict';
window.LakeEngine=(()=>{
  const {size:N,meters,regions,trees}=HydroCatalog;
  const count=N*N, area=(meters/1000)**2;
  const date=s=>{const t=s.split('_')[2];return [t.slice(0,4),t.slice(4,6),t.slice(6)].join('.')};
  const fmt=n=>n.toLocaleString('en-US',{minimumFractionDigits:1,maximumFractionDigits:1});
  const signed=n=>(n<0?'−':n>0?'+':'')+fmt(Math.abs(n));
  const clean=v=>v===4||v===5||v===6;
  const canvas=(n=N)=>{const c=document.createElement('canvas');c.width=c.height=n;return c};
  const block=49, across=N/block;
  const toId=(x,y)=>Math.floor(x/block)+across*Math.floor(y/block);
  function blank(i){
    const col=i%across,row=Math.floor(i/across);
    return {index:i,code:String.fromCharCode(65+row)+String(col+1).padStart(2,'0'),x:col*block,y:row*block,loss:0,gain:0,stable:0,valid:0,change:0};
  }
  function predict(data,i){
    let p=0;
    for(let k=0;k<trees.length;k++){
      const tree=trees[k];
      let node=tree[0];
      while(node[0]>=0)node=tree[data[i+node[0]]<=node[1]?node[2]:node[3]];
      p+=node[4];
    }
    return p/trees.length;
  }
  const clip=v=>Math.min(1,Math.max(0,v));
  const stretch=v=>Math.pow(clip((v-2)/82),.78)*228;
  const tones=Array.from({length:256},(_,i)=>stretch(i));
  // Operational triage, not a learned probability or a second ground truth.
  function route(t){
    const changed=t.loss+t.gain, fraction=changed?t.agree/changed:null;
    let lane='observe',label='常规观察',reason='两种方法均未检出变化。';
    if(t.valid<block*block*.70){
      lane='missing';label='需补图';reason='共同有效像元不足 70%，先补充影像。';
    }else if(changed||t.indexOnly){
      if(fraction>=.5 && t.agree*area>=1){
        lane='check';label='优先核查';reason='同向占比达到 50%，且同向面积达到 1 km²。建议核查边界。';
      }else{
        lane='read';label='人工判读';
        reason=!changed?'仅指数检出变化，建议查看两期自然色。':fraction<.5?'同向占比不足 50%，先查光谱、季节和云影。':'同向面积不足 1 km²，先核实局部变化。';
      }
    }
    return {lane,label,reason,fraction};
  }
  function render(data,d,types,mode,evidence){
    const c=canvas(),context=c.getContext('2d'),im=context.createImageData(N,N);
    const colors=im.data;
    for(let i=0;i<count;i++){
      const k=(d*count+i)*6,offset=i*4,kind=types[i];
      let r=data[k+2],g=data[k+1],b=data[k],nir=data[k+3],swir=data[k+4];
      const water=kind===3||kind===(d?2:1);
      if(!kind && mode!=='rgb'){
        const shade=((i%N+Math.floor(i/N))%10<3)?41:29;
        r=shade;g=shade+7;b=shade+15;
      }else if(mode==='evidence'){
        const shade=tones[g]*.45,k=evidence[i];
        r=8+shade*.64;g=20+shade*.9;b=32+shade;
        if(k===1){r=86;g=244;b=198}
        else if(k===2){r=255;g=171;b=83}
        else if(k===3){r=169;g=148;b=255}
      }else if(mode==='change'){
        if(kind===1){r=255;g=139;b=71}
        else if(kind===2){r=92;g=244;b=190}
        else if(kind===3){r=34;g=120;b=222}
        else {const a=tones[g]*.5;r=10+a*.7;g=21+a*.84;b=32+a}
      }else if(mode==='rgb'){
        r=tones[r]*1.19;g=tones[g]*1.13;b=tones[b]*1.1;
      }else if(water){
        const s=clip(.21+g/86-swir/200);
        r=6+27*s;g=68+157*s;b=119+125*s;
      }else{
        const p=clip((swir+nir*.31-15)/144);
        const v=clip((nir-r)/100);
        r=26+p*147-v*46;g=41+p*118+v*10;b=47+p*96-v*23;
      }
      colors[offset]=r;colors[offset+1]=g;colors[offset+2]=b;colors[offset+3]=255;
    }
    context.putImageData(im,0,0);
    return c;
  }
  async function unpack(encoded){
    const compressed=Uint8Array.from(atob(encoded),ch=>ch.charCodeAt(0));
    return new Uint8Array(await new Response(new Blob([compressed]).stream().pipeThrough(new DecompressionStream('gzip'))).arrayBuffer());
  }
  async function analyze(idx,region=regions[idx],raw){
    const bytes=raw||await unpack(HydroRasters[idx]);
    if(bytes.length!==count*12)throw Error('波段数据不完整');
    const tiles=Array.from({length:across**2},(_,i)=>blank(i));
    const stats=blank(0),types=new Uint8Array(count),evidence=new Uint8Array(count);
    for(const t of tiles)Object.assign(t,{agree:0,indexOnly:0,opposite:0,examples:[]});
    // Flags encode pixels valid in both years only. SCL is never a model input.
    for(let y=0;y<N;y++){
      if(y%120===0)await new Promise(resolve=>setTimeout(resolve,0));
      for(let x=0;x<N;x++){
        const i=x+y*N,a=i*6,b=a+6*count;
        if(!clean(bytes[a+5])||!clean(bytes[b+5]))continue;
        const prior=predict(bytes,a)>.5,after=predict(bytes,b)>.5;
        const cell=tiles[toId(x,y)];
        stats.valid++;cell.valid++;
        const type=prior?(after?3:1):(after?2:4);
        types[i]=type;
        const early=bytes[a+1]>bytes[a+3],late=bytes[b+1]>bytes[b+3];
        if(prior!==after){
          if(early===prior&&late===after){cell.agree++;evidence[i]=1}
          else{evidence[i]=2;if(early!==late)cell.opposite++}
        }else if(early!==late){cell.indexOnly++;evidence[i]=3}
        const k=evidence[i];
        if(k){
          // Choose a reproducible example near the cell centre for each evidence class.
          const dist=(x-cell.x-24)**2+(y-cell.y-24)**2;
          if(!cell.examples[k]||dist<cell.examples[k].dist)cell.examples[k]={i,dist};
        }
        if(type===1){cell.loss++;stats.loss++}
        if(type===2){cell.gain++;stats.gain++}
        if(type===3){cell.stable++;stats.stable++}
      }
    }
    const sums=[stats.loss+stats.stable,stats.gain+stats.stable];
    if(stats.valid!==region.valid||sums.some((x,i)=>x!==region.counts[i]))throw Error('浏览器推理结果与训练脚本不一致');
    for(const t of tiles){t.change=(t.loss+t.gain)*area;t.route=route(t)}
    const top=tiles.filter(t=>t.valid>=block*block*.7).sort((a,b)=>b.change-a.change).slice(0,3);
    const cache={};
    function images(mode){
      if(!cache[mode])cache[mode]=['change','evidence'].includes(mode)?[render(bytes,1,types,mode,evidence)]:[0,1].map(i=>render(bytes,i,types,mode));
      return cache[mode];
    }
    const describe=i=>['无效区','水转陆','陆转水','稳定水域','稳定陆地'][types[i]];
    function probe(i){
      return [0,1].map(d=>{
        const start=(d*count+i)*6;
        const g=bytes[start+1],ir=bytes[start+3];
        return {score:clean(bytes[start+5])?predict(bytes,start):null,ndwi:clean(bytes[start+5])&&g+ir?(g-ir)/(g+ir):null,
          bands:[...bytes.slice(start,start+5)].map(v=>(v*24/10000).toFixed(3))};
      });
    }
    return {region,idx,stats,sums,tiles,top,images,describe,probe,types,evidence,dates:region.scenes.map(date)};
  }
  return {analyze,unpack,area,count,block,toId,N,fmt,signed,date,canvas,route};
})();

