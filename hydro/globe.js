'use strict';
// Orthographic camera. A pixel ray intersects the unit sphere at (x, y, sqrt(1-r²)).
// Shading and the marker use the same camera basis in Earth-fixed coordinates.
window.createPlanet = (canvas,pin) => {
  const T=THREE, v=new T.Vector3(), V=(x,y,z)=>new T.Vector3(x,y,z);
  const renderer=new T.WebGLRenderer({canvas,antialias:true,powerPreference:'high-performance'});
  const scene=new T.Scene(),camera=new T.OrthographicCamera(-1,1,1,-1,.01,650);
  camera.position.z=300;
  const rad=Math.PI/180;
  const loader=new T.TextureLoader();
  let dirty=true;
  const vector=(lon,lat)=>V(Math.cos(lat)*Math.cos(lon),Math.sin(lat),Math.cos(lat)*Math.sin(lon));
  const uniforms={
    east:{value:V()}, north:{value:V()}, front:{value:V()}, phase:{value:0},detail:{value:0},
    center:{value:new T.Vector2()},radius:{value:1},size:{value:new T.Vector2()},
  };
  for(const kind of ['day','night','cloud']){
    const map=loader.load(PlanetAssets[kind],()=>{dirty=true});
    map.wrapS=T.RepeatWrapping;
    // Do not let the longitude discontinuity select the coarsest mip near ±180°.
    map.generateMipmaps=false;map.minFilter=T.LinearFilter;
    uniforms[kind]={value:map};
  }
  const planet=new T.ShaderMaterial({
    uniforms,depthTest:false,depthWrite:false,
    vertexShader:`varying vec2 frag;
    void main(){frag=uv;gl_Position=vec4(position.xy,0.,1.);}`,
    fragmentShader:`
      varying vec2 frag;
      uniform vec2 size,center;
      uniform float radius,phase,detail;
      uniform vec3 east,north,front;
      uniform sampler2D day,night,cloud;
      const float PI=3.14159265;
      float hash(vec2 p){
        vec3 q=fract(p.xyx*vec3(.1031,.1030,.0973));
        q+=dot(q,q.yzx+33.33);
        return fract((q.x+q.y)*q.z);
      }
      float dust(vec2 p,float chance){
        vec2 f=fract(p)-.5;
        float h=hash(floor(p));
        return step(chance,h)*exp(-dot(f,f)*(105.+h*52.))*pow(h,12.);
      }
      void main(){
        vec2 pix=frag*size;
        vec2 p=(pix-center)/radius;
        float r=length(p);
        vec3 sun=normalize(vec3(-.46,.84,-.175));
        float level=clamp(dot(normalize(p+.00001),sun.xy)*.6+.48,0.,1.);
        float edge=abs(1.-r);
        float halo=exp(-edge*12.);
        vec2 lightPos=vec2(-.47,.883);
        float d=length(p-lightPos);
        vec3 c;
        if(r>1.){
          float a=.2+.8*level;
          vec3 sky=vec3(.009,.023,.05)+vec3(.007,.024,.059)*smoothstep(.12,1.,frag.x);
          float stars=.29*dust(pix/7.3,.958)+.50*dust(pix/13.4,.928)+.81*dust(pix/20.,.974);
          sky+=stars*mix(vec3(.57,.74,.98),vec3(1.),hash(floor(pix)));
          c=sky+vec3(.012,.18,.42)*a*a*exp(-edge*4.5)
           +vec3(.01,.35,.80)*a*exp(-edge*30.)
           +vec3(.24,.62,.98)*exp(-edge*150.)*(.4+.75*level);
          c+=vec3(.18,.39,.49)*exp(-6.*d);
        }else{
          float z=sqrt(max(0.,1.-dot(p,p)));
          vec3 n=vec3(p,z);
          vec3 globe=east*n.x+north*n.y+front*n.z;
          vec2 uv=vec2(.5+atan(globe.z,globe.x)/(2.*PI),.5+asin(clamp(globe.y,-1.,1.))/PI);
          float diffuse=dot(n,sun);
          float blend=smoothstep(-.24,.32,diffuse);
          vec3 albedo=texture2D(day,uv).rgb;
          float sea=smoothstep(.036,.115,albedo.b-albedo.r);
          vec3 water=vec3(.016,.107,.23)+vec3(.014,.195,.398)*albedo.b;
          vec3 ground=pow(albedo,vec3(1.25))*vec3(.91,1.,1.04);
          vec3 land=mix(ground,water,sea);
          vec2 u=uv+vec2(phase,0.);
          float clouds=smoothstep(.03,.85,texture2D(cloud,u).r);
          float shadow=texture2D(cloud,u+vec2(-.002,.0021)).r;
          vec3 base=land*(1.-shadow*.62)*(.72+.65*max(0.,diffuse));
          float glint=pow(max(0.,dot(n,normalize(sun+vec3(0.,0.,1.)))),62.);
          base+=vec3(.93,.84,.73)*glint*sea*.56;
          vec3 daylight=mix(base,vec3(.98,.995,1.)*(.47+.64*max(0.,diffuse)),clouds*.94);
          vec3 cities=texture2D(night,uv).rgb;
          vec3 dark=vec3(.008,.02,.048)+ground*vec3(.035,.078,.154)+clouds*vec3(.056,.093,.16);
          float lightMask=smoothstep(.085,.45,cities.r);
          dark+=cities*vec3(1.64,1.28,.82)*lightMask*(1.28-.68*clouds);
          c=mix(dark,daylight,blend);
          c+=vec3(.02,.105,.187)*exp(-abs(diffuse)*5.);
          c+=vec3(.048,.27,.52)*pow(1.-z,2.2)*(.45+.72*level);
          c=mix(c,vec3(.61,.86,1.),pow(1.-z,7.)*level);
          c+=vec3(.12,.36,.68)*exp(-edge*150.);
        }
        c+=vec3(.7,.88,1.)*(.78*exp(-d*37.)+.22*exp(-d*9.));
        c+=vec3(.52,.72,1.)*exp(-abs(p.y-lightPos.y)*320.)*exp(-d*5.);
        if(r<=1. && detail>0.){
          vec3 n=east*p.x+north*p.y+front*sqrt(max(0.,1.-dot(p,p)));
          vec2 uv=vec2(.5+atan(n.z,n.x)/(2.*PI),.5+asin(clamp(n.y,-1.,1.))/PI);
          vec3 m=texture2D(day,uv).rgb;
          vec3 terrain=vec3(.012,.043,.083)+m*vec3(.22,.35,.45);
          c=mix(c,terrain,detail);
        }
        c+=(hash(pix)-.5)/255.;
        gl_FragColor=vec4(c,1.);
      }`
  });
  const sky=new T.Mesh(new T.PlaneGeometry(2,2),planet);
  sky.frustumCulled=false;sky.renderOrder=-100;
  scene.add(sky);
  // Tilted orbital paths have a visible front arc and an occluded rear arc.
  const orbitGroup=new T.Group();
  scene.add(orbitGroup);
  const orbit=(t,a,b,tilt)=>{
    const x=a*Math.cos(t),y=b*Math.sin(t);
    return V(x*Math.cos(tilt)-y*Math.sin(tilt),x*Math.sin(tilt)+y*Math.cos(tilt),-Math.sin(t));
  };
  const orbitalPaths=[[1.27,.405,.48],[1.16,.83,-.84]];
  orbitalPaths.forEach(([a,b,q],j)=>{
    const pts=[];
    for(let i=0;i<600;i++){
      let t=2*Math.PI*i/600;
      const p=orbit(t,a,b,q);
      if(p.z<0 && Math.hypot(p.x,p.y)<1)continue;
      pts.push(p,orbit(t+.01055,a,b,q));
    }
    const arc=new T.LineSegments(new T.BufferGeometry().setFromPoints(pts),
      new T.LineBasicMaterial({color:j?0x98cffe:0xb0ecff,transparent:true,opacity:j?.18:.36,depthTest:false}));
    arc.renderOrder=1;orbitGroup.add(arc);
  });
  function spark(color){
    const c=document.createElement('canvas');c.width=c.height=96;
    const ctx=c.getContext('2d'),g=ctx.createRadialGradient(48,48,0,48,48,48);
    g.addColorStop(0,'white');g.addColorStop(.14,'white');g.addColorStop(.19,color);
    g.addColorStop(.34,color+'66');g.addColorStop(1,color+'00');ctx.fillStyle=g;ctx.fillRect(0,0,96,96);
    const sprite=new T.Sprite(new T.SpriteMaterial({map:new T.CanvasTexture(c),transparent:true,depthTest:false,blending:T.AdditiveBlending}));
    sprite.scale.setScalar(.075);sprite.renderOrder=2;orbitGroup.add(sprite);return sprite;
  }
  const sats=[spark('#9bdcff'),spark('#76f9ea')];
  const satellite=makeOrbiter(T);
  scene.add(satellite,new T.HemisphereLight(0xb1daff,0x566783,1.16));
  const keyLight=new T.DirectionalLight(0xfff5df,3.1);
  keyLight.position.set(4,6,2);
  scene.add(keyLight);
  let w,h,cx,cy,r,scale=1,zoom=1,shift=0,exploring=false,layer;
  let lon=134*rad,lat=11*rad, toLon=lon,toLat=lat;
  let flying=false,mark, time=0,drag=null,down=false,visible=true,paused=false;
  const anchor=()=>w<760 && h>w*.95;
  function resize(){
    w=canvas.clientWidth;h=canvas.clientHeight;
    if(w<2||h<2)return;
    const mobile=anchor();
    r=mobile?Math.min(w*.396,h*.218):Math.min(w*.301,h*.412);
    cx=w*(mobile?.5:.691);cy=mobile?h*.291:h*.532;
    camera.left=-w/2;camera.right=w/2;camera.top=h/2;camera.bottom=-h/2;camera.updateProjectionMatrix();
    const ratio=Math.min(1.7,devicePixelRatio,Math.sqrt(2800000/(w*h)));
    renderer.setPixelRatio(ratio);renderer.setSize(w,h,false);
    uniforms.size.value.set(w,h);
    uniforms.center.value.set(cx,h-cy);
    orbitGroup.position.set(cx-w/2,h/2-cy,0);
    dirty=true;
  }
  new ResizeObserver(resize).observe(canvas);
  document.addEventListener('visibilitychange',()=>{if(!document.hidden&&visible){resize();dirty=true}});
  canvas.addEventListener('webglcontextrestored',()=>{resize();dirty=true});
  resize();
  const bound=(n,low,high)=>Math.max(low,Math.min(high,n));
  function focus(coords){
    flying=false;mark=vector(coords[0]*rad,coords[1]*rad);
    const desired=(coords[0]+12)*rad;
    toLon=lon+Math.atan2(Math.sin(desired-lon),Math.cos(desired-lon));
    toLat=(coords[1]-10)*rad;zoom=1;
    dirty=true;
  }
  function fly(x,y,z){
    const delta=x*rad-lon;
    toLon=lon+Math.atan2(Math.sin(delta),Math.cos(delta));
    toLat=bound(y*rad,-Math.PI/2,Math.PI/2);
    zoom=bound(z,.74,80);flying=true;dirty=true;
  }
  function locate(X,Y){
    const x=(X-cx)/(r*scale),y=(cy-Y)/(r*scale),q=1-x*x-y*y;
    if(q<0)return null;
    const p=uniforms.front.value.clone().multiplyScalar(Math.sqrt(q))
      .addScaledVector(uniforms.east.value,x).addScaledVector(uniforms.north.value,y);
    return [Math.atan2(p.z,p.x)/rad,Math.asin(bound(p.y,-1,1))/rad];
  }
  function changeZoom(f,x=cx,y=cy){
    flying=false;
    const spot=locate(x,y),old=zoom,first=!exploring;
    layer.enter();
    zoom=bound(zoom*f,.74,80);
    if(spot&&f>1){
      const a=first?1:1-old/zoom;
      const d=spot[0]*rad-toLon;
      toLon+=Math.atan2(Math.sin(d),Math.cos(d))*a;
      toLat+=(spot[1]*rad-toLat)*a;
    }
    dirty=true;
  }
  function local(e){
    const b=canvas.getBoundingClientRect();
    return [e.clientX-b.left,e.clientY-b.top];
  }
  canvas.onwheel=e=>{e.preventDefault();changeZoom(Math.exp(-bound(e.deltaY*(e.deltaMode?18:1),-400,400)*.0025),...local(e))};
  const touches=new Map();
  let tap,span;
  const distance=()=>{const [a,b]=touches.values();return Math.hypot(a[0]-b[0],a[1]-b[1])};
  canvas.onpointerdown=e=>{
    if(e.button!==0)return;
    canvas.setPointerCapture(e.pointerId);
    touches.set(e.pointerId,local(e));
    drag=local(e);down=true;
    tap=touches.size===1?drag:null;
    if(touches.size===2)span=distance();
    flying=false;toLat=lat;toLon=lon;zoom=scale;
  };
  canvas.onpointermove=e=>{
    const [x,y]=local(e);
    if(!touches.has(e.pointerId)){
      canvas.style.cursor=layer?.hit(x,y)?'pointer':'grab';return;
    }
    touches.set(e.pointerId,[x,y]);
    if(touches.size>=2){
      const next=distance(),[a,b]=touches.values();
      if(next&&span)changeZoom(next/span,(a[0]+b[0])/2,(a[1]+b[1])/2);
      span=next;return;
    }
    if(tap&&Math.hypot(x-tap[0],y-tap[1])<5)return;
    tap=null;
    toLon-=(x-drag[0])/(r*scale*Math.max(.2,Math.cos(lat)));
    toLat=bound(toLat+(y-drag[1])/(r*scale),-Math.PI/2,Math.PI/2);
    drag=[x,y];dirty=true;
  };
  function end(e){
    if(!touches.delete(e.pointerId))return;
    down=touches.size>0;drag=down?touches.values().next().value:null;
    if(tap&&e.type==='pointerup'){
      const [x,y]=tap,spot=locate(x,y),lake=layer.hit(x,y);
      if(lake||spot)layer.pick(lake,spot);
    }
    tap=null;
  }
  canvas.onpointerup=canvas.onpointercancel=canvas.onlostpointercapture=end;
  let stamp=0;
  const reduced=matchMedia('(prefers-reduced-motion:reduce)').matches;
  function frame(ms){
    requestAnimationFrame(frame);
    if(!visible||!w||!h||!mark||document.hidden)return;
    const dt=Math.min(.1,(ms-stamp)/1000);
    const moving=Math.abs(lon-toLon)+Math.abs(lat-toLat)+Math.abs(zoom-scale)+Math.abs(Number(exploring)-shift)>.00003;
    if(!moving&&!dirty&&(reduced||paused||dt<.058))return;
    stamp=ms;
    const k=reduced?1:1-Math.exp(-(down?24:6)*dt);
    const angle=Math.hypot(toLon-lon,toLat-lat);
    const cruise=flying&&!reduced&&angle>.002;
    const target=cruise?Math.min(zoom,Math.max(1,.20/angle)):zoom;
    const turn=cruise&&scale>target*2&&angle>.1?k*.05:k;
    lon+=(toLon-lon)*turn;lat+=(toLat-lat)*turn;
    scale+=(target-scale)*k;
    if(!cruise)flying=false;
    shift+=(Number(exploring)-shift)*k;
    cx=w*(anchor()?.5:.691-.191*shift);
    cy=h*(anchor()?.291+.175*shift:.532+.003*shift);
    uniforms.center.value.set(cx,h-cy);
    uniforms.detail.value=Math.min(1,Math.max(0,(scale-1.45)/2));
    orbitGroup.position.set(cx-w/2,h/2-cy,0);
    orbitGroup.visible=scale<1.6;
    if(!reduced&&!paused)time+=dt;
    const east=V(-Math.sin(lon),0,Math.cos(lon)),front=vector(lon,lat);
    const north=v.crossVectors(east,front);
    uniforms.phase.value=time*.00027;
    uniforms.front.value.copy(front);uniforms.east.value.copy(east);uniforms.north.value.copy(north);
    uniforms.radius.value=r*scale;
    const px=cx+east.dot(mark)*r*scale,py=cy-north.dot(mark)*r*scale;
    pin.hidden=exploring||front.dot(mark)<0||px<0||px>w||py<75||py>h;
    pin.style.transform='translate3d('+px+'px,'+py+'px,0)';
    orbitGroup.scale.set(r*scale,r*scale,1);
    satellite.position.set(cx-w/2-r*(1.074-.055*Math.sin(time*.27)),
       h/2-cy+r*(.61+.055*Math.cos(time*.27)),55);
    satellite.scale.setScalar(r*.047);
    satellite.rotation.set(-.38+.12*Math.sin(time*.32),-.46,-.48+.045*Math.sin(time*.28),'ZYX');
    satellite.visible=!anchor()&&w>925&&scale<1.3;
    sats.forEach((s,i)=>{
      const p=orbit((i?3.83:5.5)+time*(i?-.055:.079),...orbitalPaths[i]);
      s.position.copy(p);
      s.visible=p.z>0||Math.hypot(p.x,p.y)>=1;
    });
    if(layer&&(moving||dirty))layer.draw({w,h,cx,cy,R:r*scale,scale,lon:lon/rad,lat:lat/rad,front,east,north});
    renderer.render(scene,camera);dirty=false;
  }
  requestAnimationFrame(frame);
  return {focus,fly,zoom:changeZoom,connect(api){layer=api;dirty=true},
    explore(value){exploring=value;paused=value;dirty=true},
    redraw(){dirty=true},show(value){visible=value;if(value)resize()}};
};

// Illustrative optical satellite, with framed solar arrays, a bus and a small telescope.
function makeOrbiter(T){
  const root=new T.Group();
  const metal=(color,shine=35)=>new T.MeshPhongMaterial({color,shininess:shine,specular:0x6f8095});
  const white=metal(0xdbe3e9),steel=metal(0x7990a8),black=metal(0x12243c);
  const foil=metal(0xe2921e),rim=metal(0xffcd67);
  const cube=new T.BoxGeometry();
  function add(geometry,material,x,y,z,parent=root){
    const o=new T.Mesh(geometry,material);o.position.set(x,y,z);parent.add(o);return o;
  }
  function box(x,y,z,w,h,d,m,parent){
    const o=add(cube,m,x,y,z,parent);o.scale.set(w,h,d);return o;
  }
  function disk(y,a,b,h,m){return add(new T.CylinderGeometry(a,b,h,28),m,0,y,.03)}
  const surface=document.createElement('canvas');surface.width=384;surface.height=192;
  const pen=surface.getContext('2d');
  pen.fillStyle='#a8bacf';pen.fillRect(0,0,384,192);
  for(let y=0;y<6;y++)for(let x=0;x<12;x++){
    const dark=15+(x*7+y*3)%10;
    pen.fillStyle='rgb('+dark+','+(dark+27)+','+(dark+78)+')';
    pen.fillRect(32*x,32*y,30,30);
    pen.fillStyle='#476387';
    for(let i=1;i<4;i++)pen.fillRect(32*x,32*y+i*8,30,1);
  }
  const tex=new T.CanvasTexture(surface);tex.colorSpace=T.SRGBColorSpace;
  const blue=new T.MeshPhongMaterial({map:tex,specular:0x6a92c5,shininess:18});
  box(0,0,0,1.85,1.84,1.88,white);
  box(0,.05,.99,1.63,1.47,.14,foil);
  for(let j=-3;j<=3;j++)box(j*.226,.05,1.067,.022,1.39,.013,rim);
  for(const side of [-1,1]){
    box(0,.8*side,1.05,1.87,.09,.14,white);
    box(side*1.48,.12,0,1.3,.18,.19,steel);
    box(side*.97,.08,.02,.18,1.56,1.57,foil);
    for(let j=0;j<3;j++){
      const x=side*(2.42+j*1.64);
      box(x,.12,0,1.64,1.88,.084,white);
      box(x,.12,.052,1.55,1.77,.04,blue);
      box(x,.12,.085,.032,1.77,.018,rim);
    }
    box(side*.77,1.3,0,.07,1.3,.07,steel);
    box(side*.77,1.93,0,.18,.09,.18,white);
  }
  disk(-1.09,.86,.75,.37,steel);
  disk(-1.45,.71,.62,.52,foil);
  disk(-1.81,.6,.74,.45,black);
  disk(-2.04,.76,.76,.08,white);
  disk(-2.09,.65,.65,.04,black);
  disk(-2.123,.4,.4,.04,metal(0x2c6ca8));
  disk(1.14,.17,.25,.55,steel);
  disk(1.53,.76,.16,.27,white);
  disk(1.72,.05,.05,.38,rim);
  return root;
}

