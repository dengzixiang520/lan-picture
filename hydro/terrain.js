'use strict';
// 109.8 km in the UTM grid equals one world unit. The north rim is z = -0.5.
window.createRelief=function({inspect,compare,back}){
 const T=THREE,$=id=>document.getElementById(id),canvas=$('relief');
 const {N,area,fmt,signed,count}=LakeEngine;
 const reduced=matchMedia('(prefers-reduced-motion:reduce)').matches;
 const scene=new T.Scene(),camera=new T.PerspectiveCamera(33,1,.01,30);
 const renderer=new T.WebGLRenderer({canvas,alpha:true,antialias:true,powerPreference:'high-performance'});
 const ray=new T.Raycaster(),sky=new T.Vector2(),focus=new T.Vector3(0,.02,0);
 const clamp=(x,a,b)=>Math.max(a,Math.min(b,x));
 let surface,current,epoch=0,from=0,start=0,sweep=0,raf=0,prev=0,rotating=false,immersed=false,pins=[];
 let yaw=.50,pitch=.56,zoom=1,mobile=false,live=false,dirty=true;
 const uniforms={
  early:{value:null},late:{value:null},classes:{value:null},
  tick:{value:0},previous:{value:0},mode:{value:0},progress:{value:1}
 };
 const vertexShader=`
 varying vec2 st;
 varying vec3 xyz,n;
 void main(){
   st=uv;xyz=position;n=normal;
   gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);
 }`;
 const fragmentShader=`
 varying vec2 st;
 varying vec3 xyz,n;
 uniform sampler2D early,late,classes;
 uniform float mode,previous,progress,tick;
 float cls(vec2 p){return floor(texture2D(classes,p).r*255.+.5);}
 float wet(float code,float phase){
   return code==3.||code==phase+1.?1.:0.;
 }
 void main(){
   float running=step(progress,.999);
   float line=1.-st.y;
   float phase=line<=progress?mode:previous;
   float code=cls(st);
   vec3 albedo=phase==0.?texture2D(early,st).rgb:texture2D(late,st).rgb;
   vec3 normal=normalize(n);
   vec3 sun=normalize(vec3(-.88,1.,-.54));
   vec3 eye=normalize(cameraPosition-xyz);
   float light=max(0.,dot(normal,sun));
   float edge=pow(1.-clamp(dot(normal,eye),0.,1.),2.);
   vec3 land=mix(albedo*vec3(.93,1.05,.98),vec3(.33,.47,.47),.12);
   land=land*(.34+.86*light)+vec3(.018,.039,.061);
   land+=vec3(.15,.14,.09)*pow(light,6.);
   land=mix(land,vec3(.63,.68,.67),smoothstep(.055,.16,xyz.y)*.36);
   land+=edge*vec3(.028,.055,.072);
   vec3 color=land;
   if(phase==2.){
     color=land*vec3(.43,.51,.64);
     if(code==1.)color=vec3(1.,.52,.23);
     if(code==2.)color=vec3(.31,.95,.68);
     if(code==3.)color=vec3(.095,.45,.82);
     vec2 grid=abs(fract(st*14.)-.5);
     if(texture2D(classes,st).g>.5&&max(grid.x,grid.y)>.46)color=vec3(1.,1.,.8);
   }else if(wet(code,phase)>.5){
     vec2 q=st*185.;
     float wave=sin(q.y*2.+sin(q.x*.41+tick)*.89+tick*1.3)+.52*sin(q.x*.78+q.y*3.3-tick*.73);
     vec3 ripple=normalize(vec3(wave*.053,1.,wave*.12));
     float sheen=pow(max(0.,dot(normalize(eye+sun),ripple)),23.);
     vec2 dx=vec2(.0021,0.);
     float shore=1.-.25*(wet(cls(st+dx),phase)+wet(cls(st-dx),phase)+wet(cls(st+dx.yx),phase)+wet(cls(st-dx.yx),phase));
     color=mix(vec3(.012,.19,.38),vec3(.015,.6,.75),smoothstep(.34,.93,albedo.g));
     color+=vec3(.03,.18,.24)*(.32+wave*.065)+vec3(.66,.86,1.)*(.25*sheen+.55*shore);
   }
   if(code==0.) color=vec3(.105,.15,.19)+.042*step(.55,fract((st.x+st.y)*72.));
   color+=vec3(.43,.88,.81)*exp(-abs(progress-line)*125.)*running;
   color=mix(color,vec3(.24,.45,.60),smoothstep(2.4,4.6,length(cameraPosition-xyz))*.22);
   gl_FragColor=vec4(color,1.);
 }`;
 function walls(positions,size){
   const rim=[];
   for(let i=0;i<size-1;i++)rim.push(i);
   for(let i=0;i<size-1;i++)rim.push(i*size+size-1);
   for(let i=0;i<size-1;i++)rim.push(size*size-1-i);
   for(let i=0;i<size-1;i++)rim.push((size-1-i)*size);
   rim.push(0);
   const pts=[],idx=[];
   rim.forEach((k,j)=>{
     const x=positions.getX(k),y=positions.getY(k),z=positions.getZ(k);
     pts.push(x,y,z,x,-.056,z);
     if(j>0){const a=j*2;idx.push(a-2,a-1,a,a-1,a+1,a)}
   });
   const geo=new T.BufferGeometry();
   geo.setAttribute('position',new T.Float32BufferAttribute(pts,3));geo.setIndex(idx);
   const mat=new T.ShaderMaterial({side:T.DoubleSide,
     vertexShader:`varying vec3 p;void main(){p=position;gl_Position=projectionMatrix*modelViewMatrix*vec4(p,1.);}`,
     fragmentShader:`varying vec3 p;void main(){
       float y=p.y+.056;
       float seam=1.-smoothstep(.0,.0016,abs(y-.006));
       float stripe=pow(.5+.5*sin(y*720.+sin(p.x*15.+p.z*16.)*1.5),6.);
       vec3 c=mix(vec3(.016,.048,.088),vec3(.086,.24,.28),smoothstep(.009,.13,y));
       c+=vec3(.04,.1,.12)*stripe*.53+vec3(.15,.63,.7)*seam;
       gl_FragColor=vec4(c,1.);
     }`});
   return new T.Mesh(geo,mat);
 }
 function baseStage(){
   const group=new T.Group();
   // Subtle holographic coordinate datum deck extending below the real 109.8 km DEM slab
   const deckGeo=new T.PlaneGeometry(2.35,2.35,1,1);
   deckGeo.rotateX(-Math.PI/2);
   const deckMat=new T.ShaderMaterial({
     transparent:true,depthWrite:false,side:T.DoubleSide,
     vertexShader:`varying vec2 xz;void main(){xz=position.xz;gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);}`,
     fragmentShader:`varying vec2 xz;void main(){
       vec2 a=abs(xz);
       float d=length(xz);
       float fade=smoothstep(1.16,.52,d);
       float outer=step(.505,max(a.x,a.y));
       vec2 g=abs(fract(xz*14.+.5)-.5);
       float fine=1.-smoothstep(.0,.032,min(g.x,g.y));
       vec2 gm=abs(fract(xz*2.+.5)-.5);
       float major=1.-smoothstep(.0,.012,min(gm.x,gm.y));
       float rim=1.-smoothstep(.0,.008,abs(max(a.x,a.y)-.535));
       float ring=1.-smoothstep(.0,.006,abs(d-.82));
       float glow=exp(-max(0.,max(a.x,a.y)-.5)*11.)*.22;
       float alpha=(fine*.14+major*.18+rim*.52+ring*.18)*fade*outer+glow*outer;
       vec3 col=mix(vec3(.28,.76,.88),vec3(.55,.95,.88),rim+ring*.5);
       gl_FragColor=vec4(col,clamp(alpha,0.,.65));
     }`
   });
   const deck=new T.Mesh(deckGeo,deckMat);
   deck.position.y=-.057;
   group.add(deck);
   // Crisp 14-division perimeter calibration ticks matching the 14x14 inspection grid
   const ticks=[];
   const y=-.055,r0=.515,r1=.542;
   for(let i=0;i<=14;i++){
     const u=-.5+i/14,len=i%7===0?r1+.026:r1;
     ticks.push(u,y,-r0,u,y,-len,u,y,r0,u,y,len,-r0,y,u,-len,y,u,r0,y,u,len,y,u);
   }
   const tickGeo=new T.BufferGeometry();
   tickGeo.setAttribute('position',new T.Float32BufferAttribute(ticks,3));
   group.add(new T.LineSegments(tickGeo,new T.LineBasicMaterial({color:0x8cf3e1,transparent:true,opacity:.48})));
   return group;
 }
 const size=HeightMaps.size;
 function build(c,heights){
   if(surface){
     scene.remove(surface);
     surface.traverse(o=>{o.geometry?.dispose();o.material?.dispose()});
     for(const key of ['early','late','classes'])uniforms[key].value.dispose();
   }
   const geometry=new T.PlaneGeometry(1,1,size-1,size-1);
   geometry.rotateX(-Math.PI/2);
   const pos=geometry.attributes.position;
   let low=Infinity,high=-Infinity;
   for(const z of heights){low=Math.min(low,z);high=Math.max(high,z)}
   const ex=clamp(Math.round(.17*109800/(high-low)),4,36);
   for(let i=0;i<heights.length;i++)pos.setY(i,(heights[i]-low)*ex/109800);
   geometry.computeVertexNormals();
   focus.y=(high-low)*ex/109800*.20;
   const imgs=c.images('enhanced');
   for(const [j,key] of ['early','late'].entries()){
     const tex=new T.CanvasTexture(imgs[j]);tex.anisotropy=Math.min(4,renderer.capabilities.getMaxAnisotropy());uniforms[key].value=tex;
   }
   const rgba=new Uint8Array(count*4);
   for(let i=0;i<count;i++)rgba[4*i]=c.types[i];
   for(const tile of c.top)for(let y=tile.y;y<tile.y+LakeEngine.block;y++)
     for(let x=tile.x;x<tile.x+LakeEngine.block;x++)rgba[(x+y*N)*4+1]=255;
   const tex=new T.DataTexture(rgba,N,N,T.RGBAFormat);
   tex.flipY=true;tex.needsUpdate=true;uniforms.classes.value=tex;
   surface=new T.Mesh(geometry,new T.ShaderMaterial({uniforms,vertexShader,fragmentShader}));
   surface.add(walls(pos,size),baseStage());scene.add(surface);
   $('landMeta').textContent='Mapzen DEM　·　单图幅 109.8 × 109.8 km　·　地形高度放大 '+ex+' 倍';
 }
 const tabs=[...$('landTabs').children];
 function setEpoch(j,scan=true){
   from=epoch;epoch=j;sweep=scan&&!reduced&&from!==epoch?performance.now():0;
   tabs.forEach((b,i)=>b.setAttribute('aria-pressed',String(i===epoch)));
   $('landUnit').textContent=j===2?'研究区水域净变化':'研究区水域面积 · 模型估算';
   $('landArea').textContent=j===2?signed((current.sums[1]-current.sums[0])*area):fmt(current.sums[j]*area);
   const colors=j===2?[['#ff853b','水转陆'],['#50f3ae','陆转水'],['#1878d8','稳定水域']]:[['#19d2e9','识别水域'],['#53616c','无效区']];
   $('landKey').innerHTML=colors.map(([c,k])=>'<span style="--swatch:'+c+'">'+k+'</span>').join('');
   $('landQueue').hidden=j!==2;dirty=true;
   for(const {btn} of pins)btn.hidden=true;
 }
 tabs.forEach((b,i)=>b.onclick=()=>setEpoch(i));
 function resize(){
   const w=canvas.clientWidth,h=canvas.clientHeight;
   if(!live||!w||!h)return;
   mobile=w<760;
   renderer.setPixelRatio(Math.min(1.7,devicePixelRatio,Math.sqrt(2100000/(w*h))));
   renderer.setSize(w,h,false);
   camera.aspect=w/h;
   const offset=mobile||immersed?0:-(w*.135);
   const targetY=mobile?Math.min(h*.33,(h-265)*.56):h*(immersed?.50:.515);
   camera.setViewOffset(w,h,offset,h*.5-targetY,w,h);
   camera.updateProjectionMatrix();dirty=true;
 }
 new ResizeObserver(resize).observe(canvas);
 function frame(ms){
   if(!live)return;
   raf=requestAnimationFrame(frame);
   const dt=Math.min(.08,(ms-prev)/1000);
   const t=start?clamp((ms-start)/1570,0,1):1;
   const p=sweep?clamp((ms-sweep)/1150,0,1):1;
   if(!dirty&&t===1&&p===1&&!start&&!sweep&&!rotating&&(reduced||dt<.062))return;
   if(t===1)start=0;if(p===1)sweep=0;
   prev=ms;
   if(rotating)yaw+=dt*.16;
   const entry=(1-t)**3;
   const angle=pitch+(1.5-pitch)*entry,spin=yaw*(1-entry);
   const radius=(immersed?Math.max(1.34,1.52/camera.aspect):Math.max(2.26,2.28/(camera.aspect*(mobile?.94:.65))))/zoom;
   const R=radius*(1+entry*.88);
   camera.position.set(R*Math.sin(spin)*Math.cos(angle),focus.y+R*Math.sin(angle),R*Math.cos(spin)*Math.cos(angle));
   camera.lookAt(focus);
   uniforms.previous.value=from;uniforms.mode.value=epoch;uniforms.progress.value=p;uniforms.tick.value=reduced?0:ms/1000;
   renderer.render(scene,camera);
   if(epoch===2&&p===1){
     const busy=[];
     for(const {pos,btn} of pins){
       const p=pos.clone().project(camera);
       const x=(1+p.x)*canvas.clientWidth*.5,y=(1-p.y)*canvas.clientHeight*.5;
       btn.hidden=p.z>1||p.z< -1||x<0||y<110||x>canvas.clientWidth||y>canvas.clientHeight*(mobile?.54:.93)||
         busy.some(([u,v])=>Math.abs(u-x)<51&&Math.abs(v-y)<43);
       if(!btn.hidden){
         busy.push([x,y]);btn.style.transform='translate('+Math.round(x)+'px,'+Math.round(y)+'px) translate(-50%, -100%)';
       }
     }
   }
   dirty=false;
 }
 function spin(v){rotating=v;$('spin').setAttribute('aria-pressed',String(v));dirty=true}
 function setImmersed(v){
   immersed=v;$('terrain').classList.toggle('immersed',v);
   const btn=$('landExpand');
   if(btn){btn.setAttribute('aria-pressed',String(v));btn.title=v?'恢复信息面板':'全屏沉浸视角'}
   resize();dirty=true;
 }
 function reset(){spin(false);yaw=.50;pitch=.56;zoom=1;dirty=true}
 function changeZoom(k){zoom=clamp(zoom*k,.55,5.2);dirty=true}
 if($('landExpand'))$('landExpand').onclick=()=>setImmersed(!immersed);
 $('spin').onclick=()=>spin(!rotating);
 $('closer').onclick=()=>changeZoom(1.24);
 $('farther').onclick=()=>changeZoom(1/1.24);
 $('landReset').onclick=reset;
 $('landCompare').onclick=()=>compare(epoch);
 $('landBack').onclick=back;
 function hit(x,y){
   const b=canvas.getBoundingClientRect();
   sky.set(2*(x-b.left)/b.width-1,1-2*(y-b.top)/b.height);
   ray.setFromCamera(sky,camera);
   const uv=ray.intersectObject(surface,false)[0]?.uv;
   if(!uv)return;
   return current.tiles[LakeEngine.toId(clamp(Math.floor(uv.x*N),0,N-1),clamp(Math.floor((1-uv.y)*N),0,N-1))];
 }
 const touch=new Map();
 const gap=()=>{const [a,b]=touch.values();return Math.hypot(a.x-b.x,a.y-b.y)};
 let tap=null,hover=0;
 canvas.onpointerdown=e=>{
   if(e.button!==0)return;
   canvas.setPointerCapture(e.pointerId);touch.set(e.pointerId,e);
   tap=touch.size===1?e:null;spin(false);$('landHover').hidden=true;
 };
 canvas.onpointermove=e=>{
   const last=touch.get(e.pointerId);
   if(!last){
     if(e.pointerType!=='mouse'||performance.now()-hover<65)return;
     hover=performance.now();
     const cell=hit(e.x,e.y),hint=$('landHover');
     hint.hidden=!cell;
     if(cell){
       const rect=canvas.getBoundingClientRect();
       hint.style.left=clamp(e.x-rect.left+14,0,rect.width-212)+'px';
       hint.style.top=e.y-rect.top-44+'px';
       hint.textContent=cell.code+'　'+(cell.valid?'变化 '+fmt(cell.change)+' km²':'无有效像元');
     }
     return;
   }
   if(touch.size===2){
     const d=gap();touch.set(e.pointerId,e);if(d)changeZoom(gap()/d);return;
   }
   if(tap&&Math.hypot(e.x-tap.x,e.y-tap.y)<5)return;
   tap=null;
   yaw-=(e.x-last.x)*.007;pitch=clamp(pitch+(e.y-last.y)*.005,.26,1.53);
   touch.set(e.pointerId,e);dirty=true;
 };
 canvas.onpointerleave=()=>$('landHover').hidden=true;
 canvas.onpointerup=canvas.onpointercancel=canvas.onlostpointercapture=e=>{
   if(!touch.delete(e.pointerId))return;
   const point=tap&&e.type==='pointerup'?hit(e.x,e.y):null;
   tap=null;if(point)inspect(point.index);
 };
 canvas.onwheel=e=>{e.preventDefault();changeZoom(Math.exp(-e.deltaY*.001))};
 function stop(){
   live=false;cancelAnimationFrame(raf);touch.clear();tap=null;$('landHover').hidden=true;
 }
 function open(c,lake,heights,mode){
   stop();
   if(current!==c)build(c,heights);
   current=c;live=true;
   $('landName').textContent=lake.name;
   $('landName').classList.toggle('long',lake.name.length>=4);
   $('landEn').textContent=lake.en;$('landPlace').textContent=lake.place;
   $('landNum').textContent=String(c.idx+1).padStart(2,'0')+' · '+c.region.scenes[0].split('_')[1];
   tabs[0].textContent=c.dates[0];tabs[1].textContent=c.dates[1];
   $('landQueue').lastElementChild.replaceChildren(...c.top.map(cell=>{
     const btn=document.createElement('button');
     btn.textContent=cell.code+' ↗';btn.title='变化 '+fmt(cell.change)+' km²';btn.onclick=()=>inspect(cell.index);return btn;
   }));
   pins.forEach(p=>p.btn.remove());
   pins=c.top.map(cell=>{
     const k=(cell.x+24.5)/N,l=(cell.y+24.5)/N;
     const h=surface.geometry.attributes.position.getY(Math.round(l*(size-1))*size+Math.round(k*(size-1)));
     const btn=document.createElement('button');btn.className='landPin';btn.textContent=cell.code;
     btn.title='复核 '+cell.code+' · 变化 '+fmt(cell.change)+' km²';
     btn.onclick=()=>inspect(cell.index);$('terrain').append(btn);
     return {btn,pos:new T.Vector3(k-.5,h,l-.5)};
   });
   reset();setImmersed(false);setEpoch(mode,false);resize();
   start=reduced?0:performance.now();prev=0;
   frame(performance.now());
 }
 return {open,stop};
};

