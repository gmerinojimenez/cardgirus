// 3D world of a route, built while riding from open data: elevation (Terrarium tiles), aerial photos (IGN Spain, IGN France or Esri)
// OpenStreetMap (OpenFreeMap vector tiles: woods, roads, buildings and water) and, in Spain, the buildings of the cadastre.
// Local axes in metres: x east, y up, z south.
import * as THREE from "./three.module.js";
import {SUN,random,tick,makeSky,groundDetail,roadTexture,makeSpecies,pictureMaterial,grassTuft,stone,textPlane,arch,makeCyclist} from "./props3d.js";
import {FLOOR,parseCadastre,toUtm,fromUtm,ringArea,inside,prepareBuildings,buildingMaterials,buildingGeometry} from "./buildings3d.js";

const clamp=(v,a,b)=>Math.max(a,Math.min(b,v)),lerp=(a,b,t)=>a+(b-a)*t,smooth=(a,b,v)=>{v=clamp((v-a)/(b-a),0,1);return v*v*(3-2*v)};
const mercX=lo=>(lo+180)/360,mercY=la=>{const r=la*Math.PI/180;return(1-Math.log(Math.tan(r)+1/Math.cos(r))/Math.PI)/2};
const DEM_Z=13,SEG=40,MAX_LEVEL=18,ROOT_LEVEL=10,STEP=2.5,CHUNK=80,CELL=45,NEAR_TREES=110,VEG_RADIUS=2100;
const IMAGERY={
  fr:{max:19,credit:"IGN France",url:(z,x,y)=>`https://data.geopf.fr/wmts?service=WMTS&request=GetTile&version=1.0.0&layer=ORTHOIMAGERY.ORTHOPHOTOS&style=normal&format=image/jpeg&tilematrixset=PM&tilematrix=${z}&tilerow=${y}&tilecol=${x}`},
  es:{max:19,credit:"PNOA CC-BY 4.0 scne.es",url:(z,x,y)=>`https://www.ign.es/wmts/pnoa-ma?service=WMTS&request=GetTile&version=1.0.0&layer=OI.OrthoimageCoverage&style=default&format=image/jpeg&tilematrixset=GoogleMapsCompatible&tilematrix=${z}&tilerow=${y}&tilecol=${x}`},
  esri:{max:18,credit:"Esri, Maxar, Earthstar Geographics",url:(z,x,y)=>`https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/${z}/${y}/${x}`}};

/* ---------- vector tiles ---------- */
function readVectorTile(buffer){const b=new Uint8Array(buffer),dv=new DataView(buffer),text=new TextDecoder(),out={};let p=0;
  const varint=()=>{let r=0,m=1,c;do{c=b[p++];r+=(c&127)*m;m*=128}while(c&128);return r};
  const fields=(end,f)=>{while(p<end){const t=varint(),w=t&7;let n=0;if(w===2){n=varint();const e=p+n;f(t>>3,e);p=e}else if(w===0)f(t>>3,-1);else if(w===5){f(t>>3,-5);p+=4}else if(w===1){f(t>>3,-1e9);p+=8}else throw new Error("tile")}};
  // Scalar fields: the callback reads the varint itself.
  fields(b.length,(t,end)=>{if(t!==3)return;const l={name:"",extent:4096,features:[]},keys=[],values=[],raw=[];
    fields(end,(k,e)=>{if(k===1)l.name=text.decode(b.subarray(p,e));else if(k===2)raw.push([p,e]);else if(k===3)keys.push(text.decode(b.subarray(p,e)));else if(k===4){let v=null;fields(e,(q,z)=>{v=q===1?text.decode(b.subarray(p,z)):q===2?dv.getFloat32(p,true):q===3?dv.getFloat64(p,true):varint()});values.push(v)}else if(e===-1){const v=varint();if(k===5)l.extent=v}});
    for(const[s,e]of raw){p=s;const f={type:0,tags:{},lines:[]};fields(e,(k,z)=>{if(k===2){while(p<z){const a=varint(),v=varint();f.tags[keys[a]]=values[v]}}else if(k===3)f.type=varint();else if(k===4){let x=0,y=0,c;while(p<z){const h=varint(),n=h>>3,op=h&7;if(op===7){c?.push(c[0]);continue}for(let i=0;i<n;i++){const q=varint(),r=varint();x+=(q%2?-(q+1)/2:q/2);y+=(r%2?-(r+1)/2:r/2);if(op===1)f.lines.push(c=[[x,y]]);else c.push([x,y])}}}else if(z===-1)varint()});l.features.push(f)}
    out[l.name]=l});return out}

/* ---------- route ---------- */
function decodeTrack(s){const r=[];let i=0,a=0,b=0;const n=()=>{let v=0,k=0,c;do{c=s.charCodeAt(i++)-63;v|=(c&31)<<k;k+=5}while(c>=32);return v&1?~(v>>1):v>>1};while(i<s.length){a+=n();b+=n();r.push([a/1e5,b/1e5])}return r}
// The route only has a point every 100 m. If one of the traced roads passes through them, the bends are taken from it.
function fineLine(route,tracks,toLocal){const R=[];for(const q of route)if(q.la!=null&&q.lo!=null){const[x,z]=toLocal(+q.la,+q.lo);if(!R.length||Math.hypot(x-R.at(-1).x,z-R.at(-1).z)>.5)R.push({x,z,km:q.km})}
  let best=null;
  for(const t of Object.values(tracks)){const T=decodeTrack(t).map(q=>toLocal(...q));if(Math.min(...T.map(q=>Math.hypot(q[0]-R[0].x,q[1]-R[0].z)))>60)continue;
    const L=[0];for(let i=1;i<T.length;i++)L.push(L[i-1]+Math.hypot(T[i][0]-T[i-1][0],T[i][1]-T[i-1][1]));
    let from=0,hits=0,pos=null;const pr=R.map((q,k)=>{let d=25,r=null;const want=pos==null?Infinity:pos+(q.km-R[k-1].km)*1000*3+120;
      for(let i=from;i<T.length-1&&L[i]<want;i++){const a=T[i],b=T[i+1],l=L[i+1]-L[i];if(!l)continue;const f=clamp(((q.x-a[0])*(b[0]-a[0])+(q.z-a[1])*(b[1]-a[1]))/(l*l),0,1),e=Math.hypot(a[0]+(b[0]-a[0])*f-q.x,a[1]+(b[1]-a[1])*f-q.z);if(e<d-.01){d=e;r={i,s:L[i]+f*l,x:a[0]+(b[0]-a[0])*f,z:a[1]+(b[1]-a[1])*f}}}
      if(r){hits++;from=r.i;pos=r.s}return r});
    if(!best||hits>best.hits)best={hits,pr,T,L}}
  const P=[],fine=best&&best.hits>R.length*.8;
  for(let i=0;i<R.length;i++){const a=fine&&best.pr[i],n=R[i+1],b=fine&&n&&best.pr[i+1];P.push(a?{x:a.x,z:a.z,km:R[i].km}:R[i]);
    if(a&&b&&b.s>a.s&&b.s-a.s<(n.km-R[i].km)*1700+30)for(let j=a.i+1;j<=b.i;j++)if(best.L[j]>a.s+.5&&best.L[j]<b.s-.5)P.push({x:best.T[j][0],z:best.T[j][1],km:lerp(R[i].km,n.km,(best.L[j]-a.s)/(b.s-a.s))})}
  let Q=P;
  if(fine)for(let k=0;k<2;k++){const o=[Q[0]];for(let i=0;i<Q.length-1;i++){const a=Q[i],b=Q[i+1],m=f=>({x:lerp(a.x,b.x,f),z:lerp(a.z,b.z,f),km:lerp(a.km,b.km,f)});o.push(m(.25),m(.75))}o.push(Q.at(-1));Q=o}
  else if(P.length>2){const c=new THREE.CatmullRomCurve3(P.map(q=>new THREE.Vector3(q.x,0,q.z)),false,"centripetal"),o=[],v=new THREE.Vector3(),n=12;for(let i=0;i<P.length-1;i++)for(let k=0;k<n;k++){c.getPoint((i+k/n)/(P.length-1),v);o.push({x:v.x,z:v.z,km:lerp(P[i].km,P[i+1].km,k/n)})}o.push(P.at(-1));Q=o}
  // Even steps.
  const o=[Q[0]];let rest=STEP;for(let i=1;i<Q.length;i++){const a=Q[i-1],b=Q[i],l=Math.hypot(b.x-a.x,b.z-a.z);let d=rest;while(d<=l){const f=d/l;o.push({x:lerp(a.x,b.x,f),z:lerp(a.z,b.z,f),km:lerp(a.km,b.km,f)});d+=STEP}rest=d-l}
  if(o.length<4)throw new Error("route");o.at(-1).km=Q.at(-1).km;return o}
function blur(v,r){const n=v.length,o=new Float64Array(n),s=new Float64Array(n+1);for(let i=0;i<n;i++)s[i+1]=s[i]+v[i];for(let i=0;i<n;i++){const k=Math.min(r,i,n-1-i);o[i]=(s[i+k+1]-s[i-k])/(2*k+1)}return o}

export async function createWorld(canvas,{points,km:startKm,labels,onProgress,closed:cancelled}){
  const report=onProgress||(()=>{}),located=points.filter(q=>q.la!=null&&q.lo!=null);if(located.length<2)throw new Error("route");
  const la0=+located[0].la,mx0=mercX(+located[0].lo),my0=mercY(la0),WORLD=40075016.686*Math.cos(la0*Math.PI/180);
  const toLocal=(la,lo)=>[(mercX(lo)-mx0)*WORLD,(mercY(la)-my0)*WORLD],tileAt=(z,x,y)=>[Math.floor((x/WORLD+mx0)*2**z),Math.floor((y/WORLD+my0)*2**z)];
  let closed=false;const abort=new AbortController(),get=async u=>{for(let k=0;;k++)try{const r=await fetch(u,{signal:abort.signal});if(r.status>=500&&k<2)throw new Error(r.status);return r}catch(e){if(closed||k>=2)throw e;await new Promise(f=>setTimeout(f,400*(k+1)))}};

  const renderer=new THREE.WebGLRenderer({canvas,antialias:true,powerPreference:"high-performance"});
  let ratio=Math.min(devicePixelRatio||1,1.75);renderer.setPixelRatio(ratio);renderer.toneMapping=THREE.ACESFilmicToneMapping;renderer.toneMappingExposure=.82;renderer.shadowMap.enabled=true;renderer.shadowMap.type=THREE.PCFShadowMap;
  let quality=1;const scene=new THREE.Scene(),camera=new THREE.PerspectiveCamera(58,1,.3,90000);scene.fog=new THREE.FogExp2(0xffffff,6.2e-5);
  const sky=makeSky();scene.add(sky);
  {const s=new THREE.Scene(),k=makeSky();s.add(k);const floor=new THREE.Mesh(new THREE.CircleGeometry(40,24),new THREE.MeshBasicMaterial({color:0x4f5138}));floor.rotation.x=-Math.PI/2;floor.position.y=-3;s.add(floor);const g=new THREE.PMREMGenerator(renderer);scene.environment=g.fromScene(s,0,.1,100).texture;scene.environmentIntensity=.75;g.dispose()}
  const sun=new THREE.DirectionalLight(0xfff0d6,3.5);sun.castShadow=true;sun.shadow.mapSize.set(4096,4096);const sc=sun.shadow.camera;sc.left=sc.bottom=-85;sc.right=sc.top=85;sc.near=10;sc.far=700;sun.shadow.bias=-.0004;sun.shadow.normalBias=.05;scene.add(sun,sun.target);
  scene.add(new THREE.HemisphereLight(0xa9c8ee,0x5a5840,.8));   // the trees do not use the environment map

  /* ---------- elevation ---------- */
  const dems=new Map(),demKey=(z,x,y)=>z+"/"+x+"/"+y,ready=new Map();
  const dc=new OffscreenCanvas(256,256).getContext("2d",{willReadFrequently:true});
  const loadDem=(z,x,y)=>{const k=demKey(z,x,y);if(!dems.has(k))dems.set(k,(async()=>{const r=await get(`https://s3.amazonaws.com/elevation-tiles-prod/terrarium/${z}/${x}/${y}.png`),h=new Float32Array(65536);if(r.ok){const b=await createImageBitmap(await r.blob(),{colorSpaceConversion:"none",premultiplyAlpha:"none"});dc.drawImage(b,0,0);const d=dc.getImageData(0,0,256,256).data;for(let i=0;i<65536;i++)h[i]=Math.max(0,d[i*4]*256+d[i*4+1]+d[i*4+2]/256-32768)}ready.set(k,h)})().catch(e=>{dems.delete(k);throw e}));return dems.get(k)};
  const needDem=(z,x0,z0,x1,z1)=>{const m=3/256,n=2**z,a=Math.floor((x0/WORLD+mx0)*n-m),b=Math.floor((x1/WORLD+mx0)*n+m),c=Math.floor((z0/WORLD+my0)*n-m),d=Math.floor((z1/WORLD+my0)*n+m),l=[];for(let x=a;x<=b;x++)for(let y=c;y<=d;y++)l.push(loadDem(z,x,y));return Promise.all(l)};
  let lastKey="",lastTile=null;const tileOf=(z,x,y)=>{const k=demKey(z,x,y);if(k!==lastKey){lastKey=k;lastTile=ready.get(k)}return lastTile};
  const W4=new Float64Array(4),V4=new Float64Array(4),spline=(f,o)=>{const g=1-f;o[0]=g*g*g/6;o[1]=(3*f*f*f-6*f*f+4)/6;o[2]=(3*g*g*g-6*g*g+4)/6;o[3]=f*f*f/6};
  function elevation(x,z,level=DEM_Z){const n=2**level,gx=(x/WORLD+mx0)*n*256-.5,gy=(z/WORLD+my0)*n*256-.5,ix=Math.floor(gx),iy=Math.floor(gy);spline(gx-ix,W4);spline(gy-iy,V4);const tx=Math.floor(ix/256),ty=Math.floor(iy/256),px=ix-tx*256,py=iy-ty*256,t=tileOf(level,tx,ty);let h=0;
    if(t&&px>0&&px<254&&py>0&&py<254){let o=(py-1)*256+px-1;for(let j=0;j<4;j++,o+=256)h+=V4[j]*(t[o]*W4[0]+t[o+1]*W4[1]+t[o+2]*W4[2]+t[o+3]*W4[3]);return h}
    for(let j=0;j<4;j++)for(let i=0;i<4;i++){const X=ix-1+i,Y=iy-1+j,a=Math.floor(X/256),b=Math.floor(Y/256),q=tileOf(level,a,b)||t;if(q)h+=W4[i]*V4[j]*q[q===t&&(a!==tx||b!==ty)&&!ready.get(demKey(level,a,b))?clamp(Y-ty*256,0,255)*256+clamp(X-tx*256,0,255):(Y-b*256)*256+X-a*256]}return h}

  /* ---------- road ---------- */
  report(.03);const tracks=await get("/tracks.json").then(r=>r.ok?r.json():{}).catch(()=>({})),line=fineLine(points,tracks,toLocal),N=line.length;
  let px=Float64Array.from(line,q=>q.x),pz=Float64Array.from(line,q=>q.z);const pk=Float64Array.from(line,q=>q.km);px=blur(blur(px,1),1);pz=blur(blur(pz,1),1);
  {const tiles=new Set();for(let i=0;i<N;i+=40)for(const a of[-1,1])for(const b of[-1,1])tiles.add(tileAt(DEM_Z,px[i]+a*420,pz[i]+b*420).join("/"));let done=0;await Promise.all([...tiles].map(k=>loadDem(DEM_Z,...k.split("/").map(Number)).then(()=>report(.03+.17*++done/tiles.size))))}
  // Height: the profile of the route, moved to agree with the terrain on average (a GPX can be tens of metres off).
  const alt=new Float64Array(N);{let j=0;for(let i=0;i<N;i++){while(j<points.length-2&&points[j+1].km<pk[i])j++;const a=points[j],b=points[j+1];alt[i]=lerp(a.alt,b.alt,clamp((pk[i]-a.km)/(b.km-a.km),0,1))}}
  const py=blur(blur(alt,8),8);{const off=new Float64Array(N);for(let i=0;i<N;i++)off[i]=elevation(px[i],pz[i])-py[i];const s=blur(blur(off,90),60);for(let i=0;i<N;i++)py[i]+=s[i]}
  const grid=new Map(),gk=(a,b)=>(a+32768)*65536+b+32768;for(let i=0;i<N;i++){const k=gk(Math.floor(px[i]/CELL),Math.floor(pz[i]/CELL));if(!grid.has(k))grid.set(k,[]);grid.get(k).push(i)}
  let roadD=1e9,roadY=0;
  function nearRoad(x,z){const a=Math.floor(x/CELL),b=Math.floor(z/CELL);let m=1e9,s=0,t=0;for(let i=-1;i<2;i++)for(let j=-1;j<2;j++){const l=grid.get(gk(a+i,b+j));if(l)for(const k of l){const d=(px[k]-x)**2+(pz[k]-z)**2;if(d<m)m=d;if(d<2025){const w=1/((d+3)*(d+3));s+=w;t+=w*py[k]}}}roadD=Math.sqrt(m);if(s)roadY=t/s;return roadD}
  const bump=(x,z)=>{const q=(f,s)=>{const a=x*f,b=z*f,i=Math.floor(a),j=Math.floor(b),u=a-i,v=b-j,U=u*u*(3-2*u),W=v*v*(3-2*v);return lerp(lerp(random(i,j+s),random(i+1,j+s),U),lerp(random(i,j+1+s),random(i+1,j+1+s),U),W)-.5};return q(.11,0)*.75+q(.35,9999)*.22};
  const ground=(x,z,drop=.15,flat=5.8,detail=true)=>{let h=elevation(x,z);nearRoad(x,z);if(detail)h+=bump(x,z);if(roadD<42)h+=(roadY-drop-h)*(1-smooth(flat,42,roadD));return h};
  const at=i=>{i=clamp(i,0,N-1.001);const a=Math.floor(i),f=i-a;return[lerp(px[a],px[a+1],f),lerp(py[a],py[a+1],f),lerp(pz[a],pz[a+1],f)]};
  const headingAt=i=>{const a=at(i-2.2),b=at(i+2.2);return Math.atan2(b[0]-a[0],b[2]-a[2])},angle=d=>Math.atan2(Math.sin(d),Math.cos(d));
  const indexOf=km=>{let a=0,b=N-1;if(km<=pk[0])return 0;if(km>=pk[b])return b;while(b-a>1){const m=a+b>>1;pk[m]<=km?a=m:b=m}return a+(km-pk[a])/((pk[b]-pk[a])||1)};

  /* ---------- work queue ---------- */
  // Downloads run in parallel; building happens in the frames, a few milliseconds at a time.
  const cpu=[];let waiting=[],active=0;const run=f=>new Promise((ok,no)=>cpu.push(()=>{try{ok(f())}catch(e){no(e)}}));
  const load=(d,f)=>{waiting.push({d,f})};
  function pump(ms){if(active<14&&waiting.length){waiting.sort((a,b)=>a.d-b.d);while(active<14&&waiting.length){const w=waiting.shift();active++;w.f().catch(e=>{if(!closed)console.warn("3D:",e.message||e)}).finally(()=>active--)}}
    const t=performance.now();while(cpu.length&&performance.now()-t<ms)cpu.shift()()}

  /* ---------- aerial photos ---------- */
  const mid=line[N>>1],probe=tileAt(17,mid.x,mid.z);let source="esri";
  try{if((await get(IMAGERY.fr.url(17,...probe))).ok)source="fr";else{const r=await get(IMAGERY.es.url(17,...probe));if(r.ok&&(await r.blob()).size>2500)source="es"}}catch{}
  report(.22);const images=new Map();
  const image=(z,x,y)=>{const k=demKey(z,x,y);let q=images.get(k);if(q){images.delete(k);images.set(k,q);return q}
    q=(async()=>{const up=async()=>{const p=await image(z-1,x>>1,y>>1),s=p.s/2;return{b:p.b,x:p.x+(x&1)*s,y:p.y+(y&1)*s,s}},S=IMAGERY[source];
      if(z>S.max)return up();try{let r=await get(S.url(z,x,y)),b=r.ok?await r.blob():null;
        // Outside the country the photos are missing or blank.
        if(source!=="esri"&&(!b||b.size<1700)&&z<=17){r=await get(IMAGERY.esri.url(z,x,y));b=r.ok?await r.blob():null}
        if(!b||!b.size)return up();const m=await createImageBitmap(b);return{b:m,x:0,y:0,s:m.width}}catch(e){if(closed||z<=ROOT_LEVEL)throw e;return up()}})();
    q.catch(()=>images.delete(k));images.set(k,q);if(images.size>500)images.delete(images.keys().next().value);return q};

  /* ---------- terrain ---------- */
  const detail=groundDetail(),V1=SEG+1,index=[];for(let j=0;j<SEG;j++)for(let i=0;i<SEG;i++){const a=j*V1+i;index.push(a,a+V1,a+1,a+1,a+V1,a+V1+1)}
  const rim=[];for(let i=0;i<SEG;i++)rim.push(i);for(let j=0;j<SEG;j++)rim.push(j*V1+SEG);for(let i=SEG;i>0;i--)rim.push(SEG*V1+i);for(let j=SEG;j>0;j--)rim.push(j*V1);
  rim.forEach((v,i)=>{const n=(i+1)%rim.length,a=V1*V1+i,b=V1*V1+n;index.push(v,rim[n],a,rim[n],b,a)});const indexAttr=new THREE.BufferAttribute(new Uint16Array(index),1);
  const uDetail={value:detail};
  function terrainMaterial(map,metres){const m=new THREE.MeshStandardMaterial({map,roughness:.97,metalness:0,envMapIntensity:.9});
    m.onBeforeCompile=s=>{s.uniforms.detail=uDetail;s.uniforms.soft={value:Math.max(0,Math.log2(2.4/metres))};
      s.vertexShader="varying vec3 vW;varying vec3 vN;\n"+s.vertexShader.replace("#include <project_vertex>","#include <project_vertex>\nvW=(modelMatrix*vec4(transformed,1.)).xyz;vN=normal;");
      s.fragmentShader="varying vec3 vW;varying vec3 vN;uniform sampler2D detail;uniform float soft;float gFade;float gKind;float gRock;\n"+
        "float relief(vec2 p){vec3 a=texture2D(detail,p*.43).rgb,b=texture2D(detail,p*.071).rgb;vec3 d=a*.68+b*.32;return mix(mix(d.g,d.r,gKind),d.b,gRock);}\n"+
        s.fragmentShader.replace("#include <map_fragment>",`float far=distance(vW,cameraPosition);gFade=1.-smoothstep(25.,420.,far);
          vec3 sat=texture2D(map,vMapUv).rgb;sat=mix(sat,textureLod(map,vMapUv,soft).rgb,(1.-smoothstep(12.,90.,far))*.85);
          sat=max(sat-vec3(.01,.014,.026),0.)*1.06;float lum=dot(sat,vec3(.3,.59,.11));sat=mix(vec3(lum),sat,1.2);
          gKind=smoothstep(-.04,.012,sat.g-max(sat.r*.93,sat.b));gRock=smoothstep(.8,.62,vN.y)*gFade;
          // Next to the rider an aerial photo is a grey blur: lean towards the colours of soil and grass, as bright as the photo.
          sat=mix(sat,mix(vec3(.25,.195,.13),vec3(.125,.16,.045),gKind)*clamp(lum/.17,.55,1.5),(1.-smoothstep(20.,170.,far))*.72*(1.-gRock*.7));
          float r=relief(vW.xz);if(gRock>.01)r=mix(r,relief(vec2(vW.x+vW.z,vW.y*1.3)),gRock);
          sat=mix(sat,sat*mix(vec3(.8,.95,.55),vec3(1.04,1.,.92),r),gKind*gFade*.7);
          diffuseColor.rgb*=sat*mix(1.,.28+1.5*r,gFade*.9);`)
        .replace("#include <normal_fragment_maps>",`if(gFade>.02){float e=.05,r0=relief(vW.xz),rx=relief(vW.xz+vec2(e,0.))-r0,rz=relief(vW.xz+vec2(0.,e))-r0;vec3 wn=normalize(vN-vec3(rx,0.,rz)*2.4*gFade*(1.-smoothstep(10.,120.,far)));normal=normalize((viewMatrix*vec4(wn,0.)).xyz);}`)};
    m.customProgramCacheKey=()=>"terrain";return m}
  const nodes=new Map(),terrain=new THREE.Group();scene.add(terrain);
  async function buildNode(n){const{level,x,y}=n,S=WORLD/2**level,ox=(x/2**level-mx0)*WORLD,oz=(y/2**level-my0)*WORLD,dz=clamp(level-2,6,DEM_Z);
    const[im]=await Promise.all([Promise.all([0,1,2,3].map(k=>image(level+1,x*2+(k&1),y*2+(k>>1)))),needDem(dz,ox,oz,ox+S,oz+S)]);if(closed)return;
    await run(()=>{const c=document.createElement("canvas");c.width=c.height=512;const g=c.getContext("2d");im.forEach((q,k)=>g.drawImage(q.b,q.x,q.y,q.s,q.s,(k&1)*256,(k>>1)*256,256,256));
      const t=new THREE.CanvasTexture(c);t.flipY=false;t.colorSpace=THREE.SRGBColorSpace;t.anisotropy=8;
      const d=S/SEG,w=V1+2,H=new Float32Array(w*w),near=level>=15,drop=[.9,.9,.6,.3,.15][clamp(level-14,0,4)],flat=[12,12,9,6.5,5.8][clamp(level-14,0,4)];let lo=1e9,hi=-1e9;
      for(let j=0;j<w;j++)for(let i=0;i<w;i++){const X=ox+(i-1)*d,Z=oz+(j-1)*d,h=near?ground(X,Z,drop,flat,level>16):elevation(X,Z,dz);H[j*w+i]=h;if(h<lo)lo=h;if(h>hi)hi=h}
      const M=V1*V1+rim.length,p=new Float32Array(M*3),no=new Float32Array(M*3),uv=new Float32Array(M*2);
      for(let j=0;j<V1;j++)for(let i=0;i<V1;i++){const k=j*V1+i,q=(j+1)*w+i+1,nx=(H[q-1]-H[q+1])/(2*d),nz=(H[q-w]-H[q+w])/(2*d),l=Math.hypot(nx,1,nz);p[k*3]=i*d;p[k*3+1]=H[q]-lo;p[k*3+2]=j*d;no[k*3]=nx/l;no[k*3+1]=1/l;no[k*3+2]=nz/l;uv[k*2]=i/SEG;uv[k*2+1]=j/SEG}
      rim.forEach((v,i)=>{const k=V1*V1+i;for(let a=0;a<3;a++){p[k*3+a]=p[v*3+a];no[k*3+a]=no[v*3+a]}p[k*3+1]-=S*.025+1;uv[k*2]=uv[v*2];uv[k*2+1]=uv[v*2+1]});
      const e=new THREE.BufferGeometry();e.setAttribute("position",new THREE.BufferAttribute(p,3));e.setAttribute("normal",new THREE.BufferAttribute(no,3));e.setAttribute("uv",new THREE.BufferAttribute(uv,2));e.setIndex(indexAttr);e.computeBoundingSphere();
      n.mesh=new THREE.Mesh(e,terrainMaterial(t,S/512));n.mesh.position.set(ox,lo,oz);n.mesh.receiveShadow=level>=17;n.mesh.visible=false;terrain.add(n.mesh);renderer.initTexture(t)})}
  const drop=m=>{scene.remove(m);m.parent?.remove(m);m.traverse(o=>{if(o.geometry&&!o.userData.shared){if(o.geometry.index===indexAttr)o.geometry.setIndex(null);o.geometry.dispose()}if(o.isInstancedMesh)o.dispose()})};
  function node(level,x,y){const k=demKey(level,x,y);let n=nodes.get(k);if(!n){n={level,x,y,k,S:WORLD/2**level,mesh:null,asked:false,used:0};n.x0=(x/2**level-mx0)*WORLD;n.z0=(y/2**level-my0)*WORLD;nodes.set(k,n)}return n}
  let shown=0,missing=0;
  function visitTerrain(fx,fz,now){const draw=new Set();shown=missing=0;
    const visit=n=>{n.used=now;const d=Math.hypot(Math.max(n.x0-fx,0,fx-n.x0-n.S),Math.max(n.z0-fz,0,fz-n.z0-n.S));
      if(!n.asked){n.asked=true;load(d/n.S*400+(n.level<14?0:d*.2),()=>n.used<clock-3?(n.asked=false,Promise.resolve()):buildNode(n).catch(e=>{n.failed=(n.failed||0)+1;if(n.failed<3)n.asked=false;throw e}))}
      if(n.level<MAX_LEVEL&&d<n.S*1.45){const c=[0,1,2,3].map(k=>node(n.level+1,n.x*2+(k&1),n.y*2+(k>>1))),r=c.map(visit);if(r.every(Boolean)){return true}for(const q of c)hide(q);}
      if(n.mesh){draw.add(n);return true}missing++;return false};
    const hide=q=>{draw.delete(q);if(q.level<MAX_LEVEL)for(let k=0;k<4;k++){const c=nodes.get(demKey(q.level+1,q.x*2+(k&1),q.y*2+(k>>1)));if(c&&c.used===now)hide(c)}};
    const[cx,cy]=tileAt(ROOT_LEVEL,fx,fz);for(let i=-1;i<2;i++)for(let j=-1;j<2;j++)visit(node(ROOT_LEVEL,cx+i,cy+j));
    for(const[k,n]of nodes){if(n.mesh)n.mesh.visible=draw.has(n);if(n.used<now-9&&(n.mesh||!n.asked)){if(n.mesh){n.mesh.material.map.dispose();n.mesh.material.dispose();drop(n.mesh)}nodes.delete(k)}}shown=draw.size}

  /* ---------- OpenStreetMap ---------- */
  const maps=new Map(),materials=buildingMaterials(),water=new THREE.MeshPhysicalMaterial({color:0x17414e,roughness:.12,metalness:0,transparent:true,opacity:.84,polygonOffset:true,polygonOffsetFactor:-1,polygonOffsetUnits:-1});
  const mapUrl=get("https://tiles.openfreemap.org/planet").then(r=>r.json()).then(j=>j.tiles[0]);mapUrl.catch(()=>{});
  const WIDTHS={motorway:14,trunk:11,primary:9,secondary:8,tertiary:7.5,minor:6.5,service:5,track:4,path:2.2};
  async function buildMap(x,y){const S=WORLD/2**14,ox=(x/2**14-mx0)*WORLD,oz=(y/2**14-my0)*WORLD,r=await get((await mapUrl).replace("{z}",14).replace("{x}",x).replace("{y}",y)),t=r.ok?readVectorTile(await r.arrayBuffer()):{};
    await needDem(DEM_Z,ox-30,oz-30,ox+S+30,oz+S+30);
    return run(()=>{const M=1024,g=new OffscreenCanvas(M,M).getContext("2d",{willReadFrequently:true}),out={ox,oz,S,roads:new Path2D(),green:new Path2D(),blue:new Path2D(),group:new THREE.Group()};g.fillStyle="#000";g.fillRect(0,0,M,M);g.lineJoin=g.lineCap="round";
      const each=(l,f)=>{const q=t[l];if(q)for(const a of q.features)f(a,q.extent)},path=(a,e,p,k=M,X=0,Z=0)=>{for(const l of a.lines)l.forEach((v,i)=>i?p.lineTo(X+v[0]/e*k,Z+v[1]/e*k):p.moveTo(X+v[0]/e*k,Z+v[1]/e*k))};
      const fill=(a,e,c)=>{g.fillStyle=c;g.beginPath();path(a,e,g);g.fill("evenodd")};g.globalCompositeOperation="lighter";
      each("landcover",(a,e)=>{if(a.tags.class==="wood"&&a.type===3){fill(a,e,"#0f0");path(a,e,out.green,S,ox,oz)}});
      each("water",(a,e)=>{if(a.type!==3)return;fill(a,e,"#00f");path(a,e,out.blue,S,ox,oz);if(a.tags.class==="river"||a.tags.intermittent)return;
        const P=[],I=[],local=a.lines.map(l=>l.slice(0,-1).map(v=>new THREE.Vector2(ox+v[0]/e*S,oz+v[1]/e*S))).filter(l=>l.length>2);let group=null;const groups=[];for(const l of local)THREE.ShapeUtils.area(l)>0?groups.push(group={o:l,h:[]}):group?.h.push(l);
        for(const q of groups){const all=[q.o,...q.h].flat(),b=P.length/3,hs=all.map(v=>elevation(clamp(v.x,ox,ox+S),clamp(v.y,oz,oz+S))).sort((m,n)=>m-n),h=hs[Math.floor(hs.length*.25)]+.35;for(const v of all)P.push(v.x-ox,h,v.y-oz);for(const k of THREE.ShapeUtils.triangulateShape(q.o,q.h))I.push(b+k[0],b+k[2],b+k[1])}
        if(I.length){const z=new THREE.BufferGeometry();z.setAttribute("position",new THREE.Float32BufferAttribute(P,3));z.setIndex(I);z.computeVertexNormals();const m=new THREE.Mesh(z,water);m.position.set(ox,0,oz);m.receiveShadow=true;out.group.add(m)}});
      g.strokeStyle="#f00";each("transportation",(a,e)=>{const w=WIDTHS[a.tags.class];if(!w||a.type!==2||a.tags.brunnel==="tunnel")return;g.lineWidth=(w+2.5)/S*M;g.beginPath();path(a,e,g);g.stroke();if(w>4)path(a,e,out.roads,S,ox,oz)});
      out.list=[];each("building",(a,e)=>{if(a.type!==3)return;let own=null;for(const l of a.lines){const q=l.slice(0,-1).map(v=>[ox+v[0]/e*S,oz+v[1]/e*S]);if(q.length<3)continue;
        const size=ringArea(q),h=+a.tags.render_height||10;   // almost every building without a known height comes with 10
        if(size>0)out.list.push(own={rings:[q],height:h===10&&size<400?6.4:clamp(h,3,90)});else own?.rings.push(q)}});
      out.mask=g.getImageData(0,0,M,M).data;scene.add(out.group);return out})}

  // Buildings go in quarters of a map tile (about 900 m). Near the route in Spain they come from the cadastre; elsewhere, or if it fails, from the map.
  let asking=0,failures=0,cadastral=0;
  const lo0=+located[0].lo,latitude=z=>Math.atan(Math.sinh(Math.PI*(1-2*(z/WORLD+my0))))*180/Math.PI;
  async function cadastre(ox,oz,S){if(source!=="es"||la0<35||failures>2)return null;let d=1e9;for(let i=0;i<N;i+=20)d=Math.min(d,Math.hypot(Math.max(ox-px[i],0,px[i]-ox-S),Math.max(oz-pz[i],0,pz[i]-oz-S)));if(d>250)return null;
    const at=(x,z)=>toUtm(latitude(z),lo0+x/WORLD*360),c=[at(ox,oz),at(ox+S,oz),at(ox,oz+S),at(ox+S,oz+S)],X=c.map(p=>p[0]),Y=c.map(p=>p[1]),box=[Math.floor(Math.min(...X)),Math.floor(Math.min(...Y)),Math.ceil(Math.max(...X)),Math.ceil(Math.max(...Y))].join(),ask=async t=>{const r=await fetch(`/buildings?type=${t}&box=${box}`,{signal:abort.signal});if(!r.ok)throw new Error("cadastre "+r.status);return r.text()};
    try{const[parts,buildings]=await Promise.all([ask("buildingpart"),ask("building").catch(()=>"")]);failures=0;const put=fromUtm(c,S),l=parseCadastre(parts,buildings);if(!l.length)return null;
      return l.map(b=>({...b,rings:b.rings.map(r=>r.map(p=>{const q=put(...p);return[q[0]+ox,q[1]+oz]})),height:b.floors*FLOOR+.4}))}
    catch(e){if(closed)throw e;failures++;console.warn("3D:",e.message);return null}}
  async function buildQuarter(m,qx,qy){const S=m.S/2,ox=m.ox+qx*S,oz=m.oz+qy*S,T=S/4,mine=r=>{let x=0,z=0;for(const p of r){x+=p[0]/r.length;z+=p[1]/r.length}return x>=ox&&z>=oz&&x<ox+S&&z<oz+S},touches=r=>r.some(p=>p[0]>ox-20&&p[1]>oz-20&&p[0]<ox+S+20&&p[1]<oz+S+20);
    const real=await cadastre(ox,oz,S),list=(real||m.list).filter(b=>touches(b.rings[0]));if(closed||!list.length)return;if(real)cadastral+=list.length;
    for(const b of list)b.ghost=!mine(b.rings[0]);
    // Colours of the roofs, from the photo.
    const photos=new Map(),[tx,ty]=tileAt(17,ox+T/2,oz+T/2);for(const b of list)if(!b.ghost){const p=b.rings[0][0],i=clamp(Math.floor((p[0]-ox)/T),0,3),j=clamp(Math.floor((p[1]-oz)/T),0,3);photos.set(i+"/"+j,[i,j])}
    const pictures=await Promise.all([...photos.values()].map(async([i,j])=>[i,j,await image(17,tx+i,ty+j).catch(()=>null)]));if(closed)return;
    let photo=null;await run(()=>{const g=new OffscreenCanvas(1024,1024).getContext("2d",{willReadFrequently:true});for(const[i,j,q]of pictures)if(q)g.drawImage(q.b,q.x,q.y,q.s,q.s,i*256,j*256,256,256);photo=g.getImageData(0,0,1024,1024).data;
      const k=new OffscreenCanvas(512,512).getContext("2d",{willReadFrequently:true});k.fillStyle=k.strokeStyle="#f00";k.lineWidth=2;for(const b of list){k.beginPath();for(const r of b.rings)r.forEach((p,i)=>k[i?"lineTo":"moveTo"]((p[0]-ox)/S*512,(p[1]-oz)/S*512));k.fill("evenodd");k.stroke()}
      const d=k.getImageData(0,0,512,512).data;for(let y=0;y<512;y++)for(let x=0;x<512;x++)if(d[(y*512+x)*4+3]>90)m.mask[((y+qy*512)*1024+x+qx*512)*4]=255});
    // Mean colour inside the outline, without the darkest third: shadows and courtyards.
    const roofOf=b=>{const q=b.rings[0].map(p=>[(p[0]-ox)/S*1024,(p[1]-oz)/S*1024]),xs=q.map(p=>p[0]),ys=q.map(p=>p[1]),x0=Math.max(0,Math.floor(Math.min(...xs))),x1=Math.min(1023,Math.max(...xs)),y0=Math.max(0,Math.floor(Math.min(...ys))),y1=Math.min(1023,Math.max(...ys)),step=Math.max(1,Math.floor(Math.max(x1-x0,y1-y0)/24)),l=[];
      for(let y=y0;y<=y1;y+=step)for(let x=x0;x<=x1;x+=step)if(inside(q,x+.5,y+.5)){const k=(y*1024+x)*4;if(photo[k+3])l.push([photo[k],photo[k+1],photo[k+2]])}
      if(l.length<4)return null;l.sort((a,b)=>a[0]+a[1]+a[2]-b[0]-b[1]-b[2]);const t=l.slice(Math.floor(l.length/3));return[0,1,2].map(i=>t.reduce((s,c)=>s+c[i],0)/t.length)};
    // The road of this world is as wide as it is: what would stand on it is left out.
    const free=r=>r.every((p,i)=>{const q=r[(i+1)%r.length],n=Math.ceil(Math.hypot(q[0]-p[0],q[1]-p[1])/4)||1;for(let k=0;k<n;k++)if(nearRoad(lerp(p[0],q[0],k/n),lerp(p[1],q[1],k/n))<3.7)return false;return true})&&nearRoad(r[0][0],r[0][1])>3.7;
    const kept=[];for(let i=0;i<list.length;i+=120)await run(()=>{for(const b of list.slice(i,i+120)){if(!free(b.rings[0]))continue;let lo=1e9,hi=-1e9;for(const p of b.rings[0]){const h=ground(clamp(p[0],ox-25,ox+S+25),clamp(p[1],oz-25,oz+S+25),.15,5.8,false);lo=Math.min(lo,h);hi=Math.max(hi,h)}
      kept.push({...b,roof:b.ghost?null:roofOf(b),rings:b.rings.map(r=>r.map(p=>[p[0]-ox,p[1]-oz])),floor:lo+Math.min(1.5,(hi-lo)*.5),foot:lo-1.5})}});
    const groups=new Map();await run(()=>{for(const b of prepareBuildings(kept)){const k=Math.floor(b.cx/S*4)+"/"+Math.floor(b.cz/S*4);if(!groups.has(k))groups.set(k,[]);groups.get(k).push(b)}});
    for(const l of groups.values())for(let i=0;i<l.length;i+=150)await run(()=>{if(closed)return;buildingGeometry(l.slice(i,i+150)).forEach((z,k)=>{if(!z)return;const o=new THREE.Mesh(z,materials[k]);o.position.set(ox,0,oz);o.castShadow=o.receiveShadow=true;m.group.add(o)})})}

  const mapTile=(x,y,d=0)=>{const k=x+"/"+y;let m=maps.get(k);if(!m){m={x,y,data:null};m.promise=new Promise(ok=>load(d,()=>buildMap(x,y).then(q=>{m.data=q;
      // Trees wait a little for the buildings, so as not to grow inside them.
      asking++;const all=Promise.all([0,1,2,3].map(k=>buildQuarter(q,k&1,k>>1))).catch(e=>{if(!closed)console.warn("3D:",e.message||e)}).finally(()=>{asking--;q.list=[]});Promise.race([all,new Promise(f=>setTimeout(f,12000))]).then(()=>ok(q))},e=>{ok(null);throw e})));maps.set(k,m)}return m};

  /* ---------- vegetation ---------- */
  const species=makeSpecies(renderer),near={value:new THREE.Vector3(0,0,0)},cells=new Map(),quad=new THREE.PlaneGeometry(1,1);quad.translate(0,.5,0);
  const pictures=species.map(s=>[pictureMaterial(s,near,1),pictureMaterial(s,near,1.45)]),trees=species.map(s=>[s.leaves,s.trunk].map((g,i)=>{const m=new THREE.InstancedMesh(g,i?s.bark:s.material,2200);m.count=0;m.castShadow=true;m.receiveShadow=true;m.frustumCulled=false;m.userData.shared=true;if(!i)m.setColorAt(0,new THREE.Color(1,1,1));scene.add(m);return m}));
  const north=la0>45.5?250:la0<41?-50:0;
  async function buildCell(c){const{x,y}=c,S=WORLD/65536,ox=(x/65536-mx0)*WORLD,oz=(y/65536-my0)*WORLD;c.ox=ox;c.oz=oz;c.S=S;
    const[im,map]=await Promise.all([image(16,x,y),mapTile(x>>2,y>>2).promise,needDem(DEM_Z,ox-5,oz-5,ox+S+5,oz+S+5)]);if(closed)return;
    await run(()=>{const g=new OffscreenCanvas(256,256).getContext("2d",{willReadFrequently:true});g.drawImage(im.b,im.x,im.y,im.s,im.s,0,0,256,256);c.photo=g.getImageData(0,0,256,256).data;c.map=map;
      const n=Math.round(S/4.9),d=S/n,l=species.map(()=>[]),seed=x*7919+y*104729;
      for(let j=0;j<n;j++)for(let i=0;i<n;i++){const q=j*n+i,X=(i+.1+.8*random(q,seed))*d,Z=(j+.1+.8*random(q,seed+1))*d,k=((Z/S*256|0)*256+(X/S*256|0))*4,r=c.photo[k],G=c.photo[k+1],b=c.photo[k+2],lum=(r*.3+G*.59+b*.11)/255;let wood=0;
        if(map){const a=clamp(((X+ox-map.ox)/map.S*1024)|0,0,1023),e=clamp(((Z+oz-map.oz)/map.S*1024)|0,0,1023),o=(e*1024+a)*4;if(map.mask[o]>90||map.mask[o+2]>90)continue;wood=map.mask[o+1]>90}
        const green=G>=r*.94&&G>b*1.02,p=wood?(lum<.3?.85:lum<.42&&green?.6:lum<.5?.16:.03):green&&lum<.23?.62:green&&lum<.3?.22:.006;if(random(q,seed+2)>p)continue;
        const wx=X+ox,wz=Z+oz;if(nearRoad(wx,wz)<6.2)continue;const h=ground(wx,wz),high=clamp((h+north-850)/450,0,1),t=random(q,seed+3)<high?(random(q,seed+4)<(h+north>1500?.35:.7)?2:3):random(q,seed+4)<.45?0:1,s=(wood?.72:.55)+.5*random(q,seed+5);
        l[t].push(X,h,Z,s,random(q,seed+6)*6.28,.78+.3*random(q,seed+7)+lum*.5)}
      c.list=l.map(a=>{const m=a.length/6,o=Array.from({length:m},(_,i)=>i).sort((u,v)=>random(u,5)-random(v,5)),f=new Float32Array(a.length);o.forEach((s,i)=>{for(let k=0;k<6;k++)f[i*6+k]=a[s*6+k]});return f});
      const m4=new THREE.Matrix4(),col=new THREE.Color();c.meshes=c.list.map((f,t)=>{const m=f.length/6;if(!m)return null;const q=new THREE.InstancedMesh(quad,pictures[t][0],m);q.userData.shared=true;for(let i=0;i<m;i++){const o=i*6;m4.makeScale(f[o+3],f[o+3],f[o+3]).setPosition(f[o],f[o+1],f[o+2]);q.setMatrixAt(i,m4);const v=f[o+5];q.setColorAt(i,col.setRGB(v*1.02,v,v*.9))}q.position.set(ox,0,oz);q.computeBoundingSphere();q.boundingSphere.radius+=15;scene.add(q);return q});treeVersion++})}
  let treeVersion=0,treeDone=-1,treeX=1e9,treeZ=1e9;
  function nearTrees(x,z){if(treeDone===treeVersion&&Math.hypot(x-treeX,z-treeZ)<12)return;treeDone=treeVersion;treeX=x;treeZ=z;const R=quality?NEAR_TREES:62;near.value.set(x,z,R);const n=species.map(()=>0),o=new THREE.Object3D(),col=new THREE.Color();
    for(const c of cells.values()){if(!c.list||x<c.ox-NEAR_TREES||z<c.oz-NEAR_TREES||x>c.ox+c.S+NEAR_TREES||z>c.oz+c.S+NEAR_TREES)continue;
      c.list.forEach((f,t)=>{for(let i=0;i<f.length;i+=6){const X=f[i]+c.ox,Z=f[i+2]+c.oz;if((X-x)**2+(Z-z)**2>=R*R||n[t]>=2200)continue;o.position.set(X,f[i+1],Z);o.rotation.y=f[i+4];o.scale.setScalar(f[i+3]);o.updateMatrix();const[a,b]=trees[t];a.setMatrixAt(n[t],o.matrix);b.setMatrixAt(n[t],o.matrix);a.setColorAt(n[t],col.setRGB(f[i+5]*1.05,f[i+5],f[i+5]*.9));n[t]++}})}
    trees.forEach(([a,b],t)=>{a.count=b.count=n[t];a.instanceMatrix.needsUpdate=b.instanceMatrix.needsUpdate=true;a.instanceColor.needsUpdate=true})}

  /* ---------- grass and stones next to the road ---------- */
  const G=[grassTuft(),stone()],MAX=[26000,1500],scatter=G.map((g,i)=>{const m=new THREE.InstancedMesh(g.geometry,g.material,MAX[i]);m.count=0;m.frustumCulled=false;m.receiveShadow=true;m.castShadow=i===1;m.setColorAt(0,new THREE.Color(1,1,1));scene.add(m);return m}),patches=new Map();let scatterKey="";
  const PATCH=10,REACH=5;
  function patch(a,b){const X0=a*PATCH,Z0=b*PATCH,[cx,cy]=tileAt(16,X0+5,Z0+5),c=cells.get(cx+"/"+cy);if(!c?.photo)return null;const out=[[],[]],seed=a*9176+b*6271,o=new THREE.Object3D();
    for(let i=0;i<280;i++){const x=X0+random(i,seed)*PATCH,z=Z0+random(i,seed+1)*PATCH,u=clamp((x-c.ox)/c.S*256|0,0,255),v=clamp((z-c.oz)/c.S*256|0,0,255),k=(v*256+u)*4,r=c.photo[k]/255,g=c.photo[k+1]/255,q=c.photo[k+2]/255,l=r*.3+g*.59+q*.11,earth=r-q;
      const rock=i>=276||(earth<.05&&g<r&&i%9===0);if(nearRoad(x,z)<(rock?5.2:4.4))continue;if(!rock&&(l>.68||(g<r*.84&&random(i,seed+5)>.45)||earth<-.02))continue;
      if(c.map){const e=clamp((x-c.map.ox)/c.map.S*1024|0,0,1023),f=clamp((z-c.map.oz)/c.map.S*1024|0,0,1023),w=(f*1024+e)*4;if(c.map.mask[w+2]>90||c.map.mask[w]>90&&roadD>7)continue}
      const s=rock?.15+.75*random(i,seed+2)**4:.6+.75*random(i,seed+2);o.position.set(x,ground(x,z)-(rock?s*.12:.03),z);o.rotation.set(0,random(i,seed+3)*6.3,0);o.scale.set(s,rock?s:s*(.7+.7*random(i,seed+4)),s);o.updateMatrix();const m=rock?.95:1.02/(l+.35);out[rock?1:0].push(...o.matrix.elements,...(rock?[l*.9+.12,l*.88+.11,l*.84+.1]:[(r*r*1.1+.05)*m,(g*g*1.16+.06)*m,(q*q+.015)*m]))}
    return out}
  function nearScatter(x,z){const a=Math.floor(x/PATCH),b=Math.floor(z/PATCH);let made=0,pending=false;
    for(let i=-REACH;i<=REACH;i++)for(let j=-REACH;j<=REACH;j++){if(i*i+j*j>REACH*REACH+2)continue;const k=(a+i)+"/"+(b+j);if(!patches.has(k)){if(made>=4){pending=true;continue}const p=patch(a+i,b+j);if(p){patches.set(k,p);made++}else pending=true}}
    const key=a+"/"+b+"/"+patches.size;if(key===scatterKey)return;scatterKey=key;const n=[0,0];
    for(const[k,p]of patches){const[i,j]=k.split("/").map(Number);if(Math.hypot(i-a,j-b)>REACH+1.5){patches.delete(k);continue}p.forEach((l,t)=>{for(let q=0;q<l.length&&n[t]<MAX[t];q+=19){for(let e=0;e<16;e++)scatter[t].instanceMatrix.array[n[t]*16+e]=l[q+e];for(let e=0;e<3;e++)scatter[t].instanceColor.array[n[t]*3+e]=l[q+16+e];n[t]++}})}
    scatter.forEach((m,t)=>{m.count=n[t];m.instanceMatrix.needsUpdate=m.instanceColor.needsUpdate=true})}

  /* ---------- the road and its furniture ---------- */
  const roadMaterial=new THREE.MeshStandardMaterial({map:roadTexture(),roughness:.9,transparent:true,polygonOffset:true,polygonOffsetFactor:-4,polygonOffsetUnits:-8}),metal=new THREE.MeshStandardMaterial({color:0xaeb4b8,roughness:.42,metalness:.85,side:THREE.DoubleSide}),post=new THREE.CylinderGeometry(.055,.065,.95,8),band=new THREE.CylinderGeometry(.062,.062,.16,8),white=new THREE.MeshStandardMaterial({color:0xf3f3ee,roughness:.6}),dark=new THREE.MeshStandardMaterial({color:0x17181b,roughness:.5}),stake=new THREE.BoxGeometry(.1,.95,.12);post.translate(0,.45,0);band.translate(0,.78,0);stake.translate(0,.3,0);
  const chunks=new Map(),OFF=[-4.5,-3.2,0,3.2,4.5],DY=[-.1,0,.035,0,-.1];
  const sideOf=(i,o)=>{const h=headingAt(i),[x,y,z]=at(i);return[x+Math.cos(h)*o,y,z-Math.sin(h)*o,h]};   // positive: left
  const inst=(g,m,l)=>{if(!l.length)return null;const q=new THREE.InstancedMesh(g,m,l.length);l.forEach((e,i)=>q.setMatrixAt(i,e));q.castShadow=true;q.receiveShadow=true;q.userData.shared=true;q.computeBoundingSphere();return q};
  function buildChunk(c){const a=c*CHUNK,b=Math.min(N-1,a+CHUNK),g=new THREE.Group(),[ox,oy,oz]=at(a),P=[],U=[],I=[];g.position.set(ox,oy,oz);
    for(let i=a;i<=b;i++){OFF.forEach((o,k)=>{const q=sideOf(i,-o);P.push(q[0]-ox,q[1]+DY[k]-oy,q[2]-oz);U.push((o+4.5)/9,(a*STEP%18+(i-a)*STEP)/18)})}
    for(let i=0;i<b-a;i++)for(let k=0;k<4;k++){const q=i*5+k;I.push(q,q+1,q+5,q+1,q+6,q+5)}
    const e=new THREE.BufferGeometry();e.setAttribute("position",new THREE.Float32BufferAttribute(P,3));e.setAttribute("uv",new THREE.Float32BufferAttribute(U,2));e.setIndex(I);e.computeVertexNormals();const road=new THREE.Mesh(e,roadMaterial);road.receiveShadow=true;road.renderOrder=1;g.add(road);
    const stakes=[],posts=[],o=new THREE.Object3D();
    for(const s of[-1,1]){const drops=[];for(let i=a;i<=b;i++){const q=sideOf(i,s*13);drops.push(q[1]-ground(q[0],q[2])>2.6)}
      const rail=drops.map((_,i)=>{let n=0;for(let k=-4;k<=4;k++)n+=drops[clamp(i+k,0,drops.length-1)]?1:0;if(n<5)return false;const q=sideOf(a+i,s*4.15);return nearRoad(q[0],q[2])>3.7});
      const R=[],RI=[];rail.forEach((on,i)=>{const q=sideOf(a+i,s*4.15);if(on){const k=R.length/3;[[.42,0],[.5,.05],[.58,0],[.66,.05],[.74,0]].forEach(([y,d])=>R.push(q[0]-ox-Math.cos(q[3])*s*d,q[1]+y-oy,q[2]-oz+Math.sin(q[3])*s*d));if(rail[i+1])for(let j=0;j<4;j++)RI.push(k+j,k+j+1,k+j+5,k+j+1,k+j+6,k+j+5);if((a+i)%2===0){o.position.set(q[0]-ox,q[1]-oy-.05,q[2]-oz);o.rotation.set(0,q[3],0);o.updateMatrix();stakes.push(o.matrix.clone())}}
        else if((a+i)%14===(s>0?0:7)&&nearRoad(q[0],q[2])>3.7){o.position.set(q[0]-ox,q[1]-oy-.1,q[2]-oz);o.rotation.set(0,q[3],0);o.updateMatrix();posts.push(o.matrix.clone())}});
      if(RI.length){const m=new THREE.BufferGeometry();m.setAttribute("position",new THREE.Float32BufferAttribute(R,3));m.setIndex(RI);m.computeVertexNormals();const q=new THREE.Mesh(m,metal);q.castShadow=q.receiveShadow=true;g.add(q)}}
    for(const q of[inst(stake,metal,stakes),inst(post,white,posts),inst(band,dark,posts)])if(q)g.add(q);
    // Summit style milestones: kilometres left and mean gradient of the next one.
    const end=pk[N-1];for(let k=Math.ceil(end-pk[b]-1e-6);k<=end-pk[a]&&k>=1;k++){const km=end-k;if(km<pk[a]||km>=pk[b]||km<=pk[0]+.05)continue;const i=indexOf(km),q=sideOf(i,-4.9),j=indexOf(Math.min(end,km+1)),gr=(alt[Math.floor(j)]-alt[Math.floor(i)])/10;
      const m=new THREE.Group(),sg=textPlane(.72,.95,(x,w,h)=>{x.fillStyle="#f6f5ef";x.fillRect(0,0,w,h);x.fillStyle="#ffd21f";x.fillRect(0,0,w,h*.3);x.fillStyle="#14161a";x.textAlign="center";x.font=`700 ${h*.2}px Bahnschrift,"Segoe UI",sans-serif`;x.fillText(k+" km",w/2,h*.225);x.font=`700 ${h*.3}px Bahnschrift,"Segoe UI",sans-serif`;x.fillText(Math.round(gr*10)/10+"%",w/2,h*.63);x.font=`500 ${h*.13}px Bahnschrift,"Segoe UI",sans-serif`;x.fillText(Math.round(alt[Math.floor(i)])+" m",w/2,h*.86)});
      const block=new THREE.Mesh(new THREE.BoxGeometry(.8,1.15,.22),white);block.position.set(0,.45,0);block.castShadow=block.receiveShadow=true;sg.position.set(0,.5,-.115);sg.rotation.y=Math.PI;m.add(block,sg);m.position.set(q[0]-ox,q[1]-oy-.1,q[2]-oz);m.rotation.y=q[3];g.add(m)}
    for(const[i,t]of[[8,labels.start],[N-4,labels.finish]])if(i>=a&&i<b||i===b&&b===N-1){const q=sideOf(i,0),m=arch(t);m.position.set(q[0]-ox,q[1]-oy-.15,q[2]-oz);m.rotation.y=q[3];g.add(m)}
    scene.add(g);return g}

  /* ---------- what is needed around the rider ---------- */
  let clock=0,lastPlan=-1;
  function plan(x,z){visitTerrain(x,z,clock);
    const[a,b]=tileAt(16,x,z),r=Math.ceil(VEG_RADIUS/(WORLD/65536));
    for(let i=-r;i<=r;i++)for(let j=-r;j<=r;j++){const k=(a+i)+"/"+(b+j);if(cells.has(k))continue;const S=WORLD/65536,d=Math.hypot(((a+i+.5)/65536-mx0)*WORLD-x,((b+j+.5)/65536-my0)*WORLD-z);if(d>VEG_RADIUS+S/2)continue;const c={x:a+i,y:b+j,meshes:[]};cells.set(k,c);mapTile(c.x>>2,c.y>>2).promise.then(()=>{if(!closed&&cells.get(k)===c)load(d*.8,()=>buildCell(c))})}
    for(const[k,c]of cells){const S=WORLD/65536,d=Math.hypot(((c.x+.5)/65536-mx0)*WORLD-x,((c.y+.5)/65536-my0)*WORLD-z);if(d>VEG_RADIUS+S*2){if(c.list){for(const m of c.meshes)if(m)drop(m);cells.delete(k)}continue}
      const far=d>950?1:0;if(c.list&&c.far!==far){c.far=far;c.meshes.forEach((m,t)=>{if(m){const n=c.list[t].length/6;m.material=pictures[t][far];m.count=far?Math.ceil(n*.5):n}})}}
    for(const[k,m]of maps)if(m.data){const S=m.data.S,d=Math.hypot(m.data.ox+S/2-x,m.data.oz+S/2-z);if(d>6500){drop(m.data.group);maps.delete(k)}}
    for(let c=0;c*CHUNK<N-1;c++){const i=Math.min(N-1,c*CHUNK+CHUNK/2),d=Math.hypot(px[i]-x,pz[i]-z);if(d<750&&!chunks.has(c)){chunks.set(c,null);run(()=>chunks.set(c,buildChunk(c)))}else if(d>1000&&chunks.get(c)){drop(chunks.get(c));chunks.delete(c)}}}

  /* ---------- rider and cameras ---------- */
  const rider=makeCyclist();scene.add(rider.group);
  const state={km:startKm??points[0].km,speed:0,rpm:0,grade:0},CAMERAS=["chase","close","rider","drone","tv"];let mode="chase",km=state.km,fresh=true,yaw=0,camYaw=0,orbit=0,tilt=0,zoom=1,held=false,lastDrag=-9,tv=null,spin=0;const eye=new THREE.Vector3(),look=new THREE.Vector3(),goalE=new THREE.Vector3(),goalL=new THREE.Vector3();
  const dragStart=e=>{if(e.button)return;held=[e.clientX,e.clientY];canvas.setPointerCapture(e.pointerId)},dragMove=e=>{if(!held)return;orbit-=(e.clientX-held[0])*.006;tilt=clamp(tilt+(e.clientY-held[1])*.004,-.35,1.1);held=[e.clientX,e.clientY];lastDrag=clock},dragEnd=()=>{held=false},wheel=e=>{e.preventDefault();zoom=clamp(zoom*Math.exp(e.deltaY*.001),.5,6)};
  canvas.addEventListener("pointerdown",dragStart);canvas.addEventListener("pointermove",dragMove);canvas.addEventListener("pointerup",dragEnd);canvas.addEventListener("pointercancel",dragEnd);canvas.addEventListener("wheel",wheel,{passive:false});
  function placeCamera(dt,i,p,h,grade){const cut=fresh,slope=Math.atan(grade/100);camYaw=cut?h:camYaw+angle(h-camYaw)*Math.min(1,dt*2.2);if(!held&&clock-lastDrag>4&&mode!=="drone"){orbit*=Math.exp(-dt*1.5);orbit=angle(orbit);tilt*=Math.exp(-dt*1.5)}
    let k=5,fov=58;const f=(a,d,y)=>[p[0]+Math.sin(a)*d,p[1]+y,p[2]+Math.cos(a)*d];
    if(mode==="rider"){const q=new THREE.Vector3(0,1.66,.42).applyMatrix4(rider.group.matrixWorld);goalE.copy(q);const a=h+orbit;goalL.set(q.x+Math.sin(a)*10,q.y+Math.tan(slope*.9-.1-tilt)*10,q.z+Math.cos(a)*10);k=1e3;fov=72}
    else if(mode==="tv"){const gap=tv?Math.hypot(tv[0]-p[0],tv[2]-p[2]):1e9;if(!tv||i>tv[3]+16||i<tv[3]-60||gap>150){const j=clamp(i+22+Math.random()*10,0,N-2),s=Math.random()<.5?-1:1,q=sideOf(j,s*(4.9+Math.random()*1.5));tv=[q[0],Math.max(ground(q[0],q[2]),q[1]-.5)+1+Math.random()*1.5,q[2],j];eye.set(tv[0],tv[1],tv[2]);look.set(p[0],p[1]+1,p[2])}goalE.set(tv[0],tv[1],tv[2]);goalL.set(p[0],p[1]+1,p[2]);k=8;fov=clamp(95-gap*1.4,24,62)}
    else if(mode==="drone"){spin+=dt*.06;const a=camYaw+Math.PI+orbit+spin,d=36*zoom,u=clamp(.68+tilt*.6,.1,1.4),e=f(a,d*Math.cos(u),d*Math.sin(u));goalE.set(...e);goalL.set(p[0],p[1]+2,p[2]);k=2.5}
    else{const close=mode==="close",d=(close?2.9:5.6)*zoom,a=camYaw+Math.PI+orbit+(close?.35:0),e=f(a,d*Math.cos(tilt*.8),(close?1.35:2.15)*Math.sqrt(zoom)+d*Math.sin(tilt*.8)-Math.cos(a-h)*-Math.tan(slope)*d*.9);goalE.set(...e);const l=f(h,close?.6:3.2,close?1.05:1.25);goalL.set(l[0]-Math.sin(h)*(1-Math.cos(orbit))*1.6,l[1]+Math.tan(slope)*(close?.6:3.2),l[2]-Math.cos(h)*(1-Math.cos(orbit))*1.6);k=9}
    if(mode!=="rider")goalE.y=Math.max(goalE.y,ground(goalE.x,goalE.z)+.55);const m=cut?1:1-Math.exp(-dt*k);eye.lerp(goalE,m);look.lerp(goalL,mode==="tv"?m:cut?1:1-Math.exp(-dt*k*1.2));
    camera.position.copy(eye);camera.lookAt(look);camera.fov+=(fov-camera.fov)*(cut?1:Math.min(1,dt*3));camera.updateProjectionMatrix()}

  let width=0,height=0,slow=0,frames=0,turnOf=0;
  // A weak graphics card gets smaller shadows, redrawn every other frame, and fewer full trees; if that is not enough, fewer pixels.
  function lower(){if(quality){quality=0;sun.shadow.mapSize.set(1536,1536);sun.shadow.map?.dispose();sun.shadow.map=null;sun.shadow.normalBias=.12;sc.left=sc.bottom=-62;sc.right=sc.top=62;sc.updateProjectionMatrix();renderer.shadowMap.autoUpdate=false;treeDone=-1}else{ratio=Math.max(.65,ratio*.85);renderer.setPixelRatio(ratio);width=0}}
  function frame(dt){if(closed)return;dt=Math.min(dt,.1);clock+=dt;const w=canvas.clientWidth,h=canvas.clientHeight;if(w&&h&&(w!==width||h!==height)){width=w;height=h;renderer.setSize(w,h,false);camera.aspect=w/h}
    // The bike reports three times per second: move at its speed and correct the difference little by little.
    const before=indexOf(km);if(fresh||Math.abs(state.km-km)>.06)km=state.km;else{km+=state.speed/3600*dt;if(state.live)km+=(state.km+Math.min(.3,(performance.now()-state.at)/1000)*state.speed/3600-km)*Math.min(1,dt*1.2);else km=state.km}
    const i=indexOf(km);if(Math.abs(i-before)>40){fresh=true;tv=null}const p=at(i),hd=headingAt(i);yaw=fresh?hd:yaw+angle(hd-yaw)*Math.min(1,dt*9);const turn=angle(headingAt(i+2)-headingAt(i-2))/(4*STEP),road=(at(i+1.5)[1]-at(i-1.5)[1])/(3*STEP);
    const q=sideOf(i,-1.25);rider.group.position.set(q[0],p[1]+.025,q[2]);rider.group.rotation.set(-Math.atan(road),yaw,0,"YXZ");rider.update(dt,{speed:state.speed/3.6,rpm:state.rpm,grade:state.grade,turn});rider.group.updateMatrixWorld();rider.head.visible=mode!=="rider";
    if(clock-lastPlan>.25||fresh){lastPlan=clock;plan(p[0],p[2])}nearTrees(p[0],p[2]);nearScatter(p[0],p[2]);placeCamera(dt,i,[q[0],p[1],q[2]],hd,road*100);
    const t=170/4096,sx=Math.round(p[0]/t/8)*t*8,sz=Math.round(p[2]/t/8)*t*8;sun.target.position.set(sx,p[1],sz);sun.position.copy(sun.target.position).addScaledVector(SUN,320);
    sky.material.uniforms.time.value=clock;tick(clock);fresh=false;if(!quality)renderer.shadowMap.needsUpdate=turnOf++%2===0;if(width)renderer.render(scene,camera)}
  function measure(ms){if(ms>250||cpu.length||active)return;slow+=ms;if(++frames===40){if(slow/frames>24&&(quality||ratio>.65))lower();slow=frames=0}}

  /* ---------- small map ---------- */
  const full=new Path2D();for(let i=0;i<N;i+=3)i?full.lineTo(px[i],pz[i]):full.moveTo(px[i],pz[i]);
  function radar(g,size,range){const i=indexOf(km),p=at(i),s=size/2/range;g.setTransform(1,0,0,1,0,0);g.fillStyle="#2a3029";g.fillRect(0,0,size,size);g.translate(size/2,size*.62);g.rotate(camYaw-Math.PI);g.scale(s,s);g.translate(-p[0],-p[2]);g.lineJoin=g.lineCap="round";
    for(const m of maps.values())if(m.data){g.fillStyle="#34472f";g.fill(m.data.green,"evenodd");g.fillStyle="#2f6079";g.fill(m.data.blue,"evenodd")}for(const m of maps.values())if(m.data){g.strokeStyle="#8b918c";g.lineWidth=2.6/s;g.stroke(m.data.roads)}
    g.strokeStyle="#14161a";g.lineWidth=8/s;g.stroke(full);g.strokeStyle="#ffd21f";g.lineWidth=5/s;g.stroke(full);return camYaw}

  // Ready when the surroundings are in place, or after a while if the connection is slow.
  const t0=performance.now();let most=1;
  for(;;){if(cancelled?.()){closed=true;abort.abort();renderer.dispose();renderer.forceContextLoss();throw new Error("closed")}clock+=.05;const p=at(indexOf(state.km));plan(p[0],p[2]);pump(40);nearTrees(p[0],p[2]);const left=waiting.length+active+cpu.length+asking;most=Math.max(most,left);report(.22+.78*(1-left/most)**.7);const s=(performance.now()-t0)/1000;if(left===0||s>25&&shown>4||s>6&&left<most*.06&&!missing)break;if(s>60)throw new Error("network");await new Promise(r=>setTimeout(r,16))}
  return{cameras:CAMERAS,get credit(){return IMAGERY[source].credit+(cadastral?" · © Dirección General del Catastro":"")},get camera(){return mode},set camera(m){mode=m;fresh=m!=="drone";tv=null;orbit=tilt=spin=0;zoom=1},
    get heading(){return camYaw},parts:{renderer,scene,sun,terrain,trees,scatter,rider:rider.group,chunks},setState(s){Object.assign(state,s,{at:performance.now()})},step(dt){measure(dt*1000);pump(5);frame(dt)},radar,
    stats:()=>({...renderer.info.render,ratio,quality,tiles:shown,missing,waiting:waiting.length,active,cpu:cpu.length,cadastral,trees:trees.map(t=>t[0].count),grass:scatter[0].count,source,points:N,metres:N*STEP,clock}),
    close(){closed=true;abort.abort();for(const[e,f]of[["pointerdown",dragStart],["pointermove",dragMove],["pointerup",dragEnd],["pointercancel",dragEnd],["wheel",wheel]])canvas.removeEventListener(e,f);
      scene.traverse(o=>{o.geometry?.dispose();for(const m of[o.material].flat())if(m){m.map?.dispose();m.userData.textures?.forEach(t=>t.dispose());m.dispose()}if(o.isInstancedMesh)o.dispose()});renderer.dispose();renderer.forceContextLoss()}}}
