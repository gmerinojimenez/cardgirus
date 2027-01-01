// Things of the 3D world that are made here, without downloaded models: atmosphere, textures, trees, buildings and the cyclist.
import * as THREE from "./three.module.js";

export const SUN=new THREE.Vector3(-.5,.62,.6).normalize();
export const random=(a,b=0)=>{let h=Math.imul(a|0,374761393)+Math.imul(b|0,668265263)|0;h=Math.imul(h^h>>>13,1274126177);return((h^h>>>16)>>>0)/4294967296};
const lerp=(a,b,t)=>a+(b-a)*t;

/* ---------- atmosphere ---------- */
// The haze uses the same colours as the sky, so distant mountains melt into the horizon.
const ATMOSPHERE=`
vec3 atmosphere(vec3 d){float h=max(d.y,0.),s=max(dot(d,vec3(${SUN.toArray().map(v=>v.toFixed(4))})),0.);
  vec3 c=mix(vec3(.62,.74,.86),vec3(.13,.30,.66),pow(h,.48));
  return c*1.15+vec3(1.,.82,.58)*(pow(s,6.)*.16+pow(s,40.)*.25);}`;
const C=THREE.ShaderChunk;
C.fog_pars_vertex="#ifdef USE_FOG\n varying vec3 vFogRay;\n#endif";
C.fog_vertex="#ifdef USE_FOG\n vFogRay=(vec4(mvPosition.xyz,0.)*viewMatrix).xyz;\n#endif";
C.fog_pars_fragment="#ifdef USE_FOG\n varying vec3 vFogRay;uniform vec3 fogColor;uniform float fogDensity;"+ATMOSPHERE+"\n#endif";
C.fog_fragment="";
C.tonemapping_fragment=`#ifdef USE_FOG
 {float l=length(vFogRay);vec3 r=vFogRay/max(l,.001);float f=1.-exp(-pow(l*fogDensity,1.25));gl_FragColor.rgb=mix(gl_FragColor.rgb,atmosphere(vec3(r.x,abs(r.y)*.4,r.z)),f);}
#endif
`+C.tonemapping_fragment;

export function makeSky(){
  const m=new THREE.ShaderMaterial({side:THREE.BackSide,depthWrite:false,depthTest:false,fog:false,uniforms:{time:{value:0}},
    vertexShader:"varying vec3 vD;void main(){vD=(modelMatrix*vec4(position,0.)).xyz;gl_Position=projectionMatrix*vec4(mat3(viewMatrix)*vD,1.);}",
    fragmentShader:`varying vec3 vD;uniform float time;${ATMOSPHERE}
      float h2(vec2 p){p=fract(p*vec2(123.34,456.21));p+=dot(p,p+45.32);return fract(p.x*p.y);}
      float ns(vec2 p){vec2 i=floor(p),f=fract(p);f=f*f*(3.-2.*f);return mix(mix(h2(i),h2(i+vec2(1,0)),f.x),mix(h2(i+vec2(0,1)),h2(i+vec2(1,1)),f.x),f.y);}
      float fbm(vec2 p){float a=.5,s=0.;for(int i=0;i<6;i++){s+=a*ns(p);p=mat2(1.6,1.2,-1.2,1.6)*p;a*=.5;}return s;}
      void main(){vec3 d=normalize(vD),c=atmosphere(d),sun=vec3(${SUN.toArray().map(v=>v.toFixed(4))});
        float s=max(dot(d,sun),0.);c+=vec3(1.,.93,.8)*smoothstep(.99955,.9998,s)*18.;
        if(d.y>.015){vec2 p=d.xz/(d.y+.09)*1.25+time*vec2(.0035,.0015);float n=fbm(p),k=smoothstep(.5,.78,n)*smoothstep(.015,.16,d.y);
          float lit=clamp((n-fbm(p+sun.xz*.16))*3.2+.62,0.,1.);
          c=mix(c,mix(vec3(.55,.6,.68),vec3(1.5,1.44,1.36),lit)+vec3(1.,.8,.5)*pow(s,12.)*.5,k*.92);}
        gl_FragColor=vec4(c,1.);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }`});
  const s=new THREE.Mesh(new THREE.SphereGeometry(1,32,16),m);s.frustumCulled=false;s.renderOrder=-10;return s}

/* ---------- textures ---------- */
const canvas=(w,h=w)=>{const c=document.createElement("canvas");c.width=w;c.height=h;return[c,c.getContext("2d",{willReadFrequently:true})]};
function toTexture(c,{srgb=true,repeat=false,aniso=8}={}){const t=new THREE.CanvasTexture(c);if(srgb)t.colorSpace=THREE.SRGBColorSpace;if(repeat)t.wrapS=t.wrapT=THREE.RepeatWrapping;t.anisotropy=aniso;return t}
// Cut-out textures: the transparent pixels keep the leaf colour, otherwise the mipmaps get dark edges.
function cutout(c,g,r,gr,b){const w=c.width,h=c.height,d=g.getImageData(0,0,w,h).data,o=new Uint8Array(w*h*4);
  for(let y=0;y<h;y++)for(let x=0;x<w;x++){const i=((h-1-y)*w+x)*4,j=(y*w+x)*4,a=d[i+3];o[j]=a>20?d[i]:r;o[j+1]=a>20?d[i+1]:gr;o[j+2]=a>20?d[i+2]:b;o[j+3]=a}
  const t=new THREE.DataTexture(o,w,h);t.colorSpace=THREE.SRGBColorSpace;t.generateMipmaps=true;t.minFilter=THREE.LinearMipmapLinearFilter;t.magFilter=THREE.LinearFilter;t.anisotropy=4;t.needsUpdate=true;return t}
// Ground detail, tiling: R grass, G earth and gravel, B rock.
export function groundDetail(){const n=512,o=new Uint8Array(n*n*4),grid=(f,seed)=>{const v=new Float32Array(f*f);for(let i=0;i<f*f;i++)v[i]=random(i,seed);return(x,y)=>{x=x/n*f;y=y/n*f;const i=Math.floor(x),j=Math.floor(y);let a=x-i,b=y-j;a=a*a*(3-2*a);b=b*b*(3-2*b);const q=(p,r)=>v[(r%f)*f+p%f];return lerp(lerp(q(i,j),q(i+1,j),a),lerp(q(i,j+1),q(i+1,j+1),a),b)}};
  const g=[8,16,32,64,128,256].map((f,i)=>grid(f,i+1)),r=[6,12,24,48,96,192].map((f,i)=>grid(f,i+11));
  for(let y=0;y<n;y++)for(let x=0;x<n;x++){const i=(y*n+x)*4,a=g.map(f=>f(x,y)),b=r.map(f=>f(x,y));
    const grass=a[0]*.1+a[1]*.12+a[2]*.16+a[3]*.2+a[4]*.24+a[5]*.28,pebble=Math.max(0,a[3]*a[4]*2.2-.5),earth=.3+b[2]*.14+b[4]*.18+b[5]*.18+pebble*.35;
    const ridge=1-Math.abs(b[1]*2-1),ridge2=1-Math.abs(b[3]*2-1),rock=ridge*.3+ridge2*.25+b[4]*.2+b[5]*.15+.08;
    o[i]=Math.min(255,255*(grass*1.9-.45));o[i+1]=Math.min(255,255*earth);o[i+2]=Math.min(255,255*rock);o[i+3]=255}
  const t=new THREE.DataTexture(o,n,n);t.wrapS=t.wrapT=THREE.RepeatWrapping;t.generateMipmaps=true;t.minFilter=THREE.LinearMipmapLinearFilter;t.magFilter=THREE.LinearFilter;t.anisotropy=8;t.needsUpdate=true;return t}
// Road: 9 m wide (6.4 of tarmac and the verges, which fade into the ground) by 18 m long.
export function roadTexture(){const W=512,H=1024,[c,g]=canvas(W,H),im=g.createImageData(W,H),d=im.data,half=W*3.2/9;
  for(let y=0;y<H;y++)for(let x=0;x<W;x++){const i=(y*W+x)*4,e=Math.abs(x-W/2),grain=random(x,y),large=random(x>>2,y>>2);let wear=Math.exp(-((e-W*.95/9)**2)/500);
    const ragged=half+4*Math.sin(y*Math.PI*2/H*5)+5*random(y>>3,7)+3*random(y>>1,9);
    if(e<ragged){const v=78+grain*30+large*10+wear*9;d[i]=v;d[i+1]=v*1.0;d[i+2]=v*1.02;d[i+3]=255}
    else{const v=118+grain*52+large*24;d[i]=v;d[i+1]=v*.93;d[i+2]=v*.8;d[i+3]=255*Math.max(0,Math.min(1,(W/2-e)/(W/2-half)*1.5-.15+(large-.5)*.7))}}
  g.putImageData(im,0,0);
  for(let k=0;k<9;k++){g.strokeStyle="rgba(25,25,28,.5)";g.lineWidth=1.4;g.beginPath();let x=W/2+(random(k,3)-.5)*half*1.7,y=random(k,4)*H;g.moveTo(x,y);for(let i=0;i<14;i++){x+=(random(k,i+20)-.5)*18;y+=9;g.lineTo(x,y)}g.stroke()}
  const paint=(x,y,w,h)=>{for(let j=0;j<h;j+=2)for(let i=0;i<w;i+=2){g.fillStyle=`rgba(232,230,220,${.45+.5*random(x+i,y+j)})`;g.fillRect(x+i,y+j,2,2)}};
  paint(W/2-half+14,0,6,H);paint(W/2+half-20,0,6,H);for(let y=0;y<H;y+=H/2)paint(W/2-3,y,6,H*.2);
  return toTexture(c,{repeat:true,aniso:16})}
function facadeTexture(){const[c,g]=canvas(512),N=512;g.fillStyle="#fff";g.fillRect(0,0,N,N);for(let i=0;i<9000;i++){g.fillStyle=`rgba(${random(i,1)>.5?"90,80,65":"255,255,255"},.07)`;g.fillRect(random(i,2)*N,random(i,3)*N,3+random(i,4)*9,2+random(i,5)*5)}
  for(let a=0;a<2;a++)for(let b=0;b<2;b++){const x=a*256+84,y=b*256+72,w=88,h=118;g.fillStyle="#9b948a";g.fillRect(x-7,y-7,w+14,h+18);const s=g.createLinearGradient(x,y,x+w,y+h);s.addColorStop(0,"#5d7488");s.addColorStop(.5,"#2b3742");s.addColorStop(1,"#151b21");g.fillStyle=s;g.fillRect(x,y,w,h);g.fillStyle="#e9e4da";g.fillRect(x+w/2-3,y,6,h);g.fillRect(x,y+h*.4,w,5);
    if((a+b)%2){g.fillStyle="#6b5a45";g.fillRect(x-44,y-4,36,h+8);g.fillRect(x+w+8,y-4,36,h+8)}}
  return toTexture(c,{repeat:true})}
function roofTexture(){const[c,g]=canvas(256);g.fillStyle="#b9795a";g.fillRect(0,0,256,256);for(let y=0;y<16;y++)for(let x=0;x<16;x++){const v=random(x,y);g.fillStyle=`hsl(${14+v*10},${34+v*16}%,${40+random(y,x+9)*17}%)`;g.beginPath();g.roundRect(x*16+1,y*16,14,15,5);g.fill();g.fillStyle="rgba(40,15,8,.35)";g.fillRect(x*16,y*16+13,16,3)}return toTexture(c,{repeat:true})}

/* ---------- trees ---------- */
function leafTexture(hue){const[c,g]=canvas(256);for(let i=0;i<150;i++){const a=random(i,1)*6.3,r=Math.sqrt(random(i,2))*106,x=128+Math.cos(a)*r,y=128+Math.sin(a)*r;g.save();g.translate(x,y);g.rotate(random(i,3)*6.3);g.fillStyle=`hsl(${hue+random(i,4)*18},${34+random(i,5)*16}%,${21+random(i,6)*19}%)`;g.beginPath();g.ellipse(0,0,15,7.5,0,0,7);g.fill();g.strokeStyle="rgba(210,225,150,.16)";g.beginPath();g.moveTo(-13,0);g.lineTo(13,0);g.stroke();g.restore()}return cutout(c,g,62,78,36)}
function needleTexture(){const[c,g]=canvas(256);g.strokeStyle="#4b3a29";g.lineWidth=5;g.beginPath();g.moveTo(0,128);g.lineTo(236,128);g.stroke();
  const twig=(x,y,a,l)=>{for(let i=0;i<l;i+=2.2){const px=x+Math.cos(a)*i,py=y+Math.sin(a)*i;for(const s of[-1,1]){const b=a+s*(.6+random(i*9+x,s+y)*.5),n=13+random(i+y,x)*9;g.strokeStyle=`hsl(${98+random(i,x+s)*24},${26+random(x,i)*14}%,${17+random(y,i+s)*18}%)`;g.lineWidth=2;g.beginPath();g.moveTo(px,py);g.lineTo(px+Math.cos(b)*n,py+Math.sin(b)*n);g.stroke()}}};
  twig(20,128,0,222);for(let i=0;i<9;i++){const x=30+i*22,l=92*(1-i/11);twig(x,128,.85,l);twig(x+8,128,-.85,l)}return cutout(c,g,44,58,32)}
function cards(list){const n=list.length,p=new Float32Array(n*12),no=new Float32Array(n*12),uv=new Float32Array(n*8),co=new Float32Array(n*12),ix=[];
  list.forEach((q,i)=>{[[0,0],[1,0],[1,1],[0,1]].forEach(([u,v],k)=>{const o=i*12+k*3,w=q.o.clone().addScaledVector(q.a,u).addScaledVector(q.b,v),N=q.n(w),s=q.s(w);w.toArray(p,o);N.toArray(no,o);co[o]=co[o+1]=co[o+2]=s;uv[i*8+k*2]=u;uv[i*8+k*2+1]=v});const z=i*4;ix.push(z,z+1,z+2,z,z+2,z+3)});
  const g=new THREE.BufferGeometry();g.setAttribute("position",new THREE.BufferAttribute(p,3));g.setAttribute("normal",new THREE.BufferAttribute(no,3));g.setAttribute("uv",new THREE.BufferAttribute(uv,2));g.setAttribute("color",new THREE.BufferAttribute(co,3));g.setIndex(ix);return g}
const V=(x,y,z)=>new THREE.Vector3(x,y,z);
function broadleaf(seed,cy,rx,ry,n){const blobs=Array.from({length:6},(_,i)=>{const a=i*2.4+seed;return{c:V(Math.cos(a)*rx*.5,cy+(random(i,seed)-.45)*ry*.9,Math.sin(a)*rx*.5),r:.55+.2*random(i,seed+1)}}),l=[],centre=V(0,cy-ry*.35,0);
  for(let i=0;i<n;i++){const b=blobs[i%6],a=random(i,seed+2)*6.28,z=random(i,seed+3)*2-1,s=Math.sqrt(1-z*z),c=b.c.clone().add(V(Math.cos(a)*s*rx*b.r,z*ry*b.r,Math.sin(a)*s*rx*b.r)),size=rx*(.55+.3*random(i,seed+4));
    const u=V(random(i,5)-.5,random(i,6)-.5,random(i,7)-.5).normalize(),w=V(random(i,8)-.5,random(i,9)-.5,random(i,10)-.5).cross(u).normalize();
    l.push({a:u.clone().multiplyScalar(size),b:w.clone().multiplyScalar(size),o:c.addScaledVector(u,-size/2).addScaledVector(w,-size/2),n:q=>q.clone().sub(centre).normalize(),s:q=>Math.min(1,.38+.62*Math.max(0,(q.y-cy+ry)/(2*ry))*Math.min(1,Math.hypot(q.x,q.z)/rx+.45))})}
  return cards(l)}
function conifer(seed,h,base,w){const l=[],L=23;for(let i=0;i<L;i++){const t=i/(L-1),y=lerp(base,h*.97,t),r=w*(1-t)**.85+.42;for(let k=0;k<8;k++){const a=k*.7854+i*1.3+random(i*9+k,seed)*.6,d=V(Math.cos(a),0,Math.sin(a)),s=V(-d.z,0,d.x),len=r*(.8+.35*random(k,i+seed)),W=len*1.05,roll=(random(i,k+seed)-.5)*1.3;
    const u=d.clone().multiplyScalar(len).add(V(0,len*(-.3+.75*t),0)),v=s.multiplyScalar(W*Math.cos(roll)).add(V(0,W*Math.sin(roll),0));
    l.push({a:u,b:v,o:V(0,y,0).addScaledVector(v,-.5),n:q=>V(q.x,w*.55,q.z).normalize(),s:q=>Math.min(1,.34+.66*Math.hypot(q.x,q.z)/(r+.01))})}}return cards(l)}
const trunk=(h,r)=>{const g=new THREE.CylinderGeometry(r*.35,r,h,7,3);g.translate(0,h/2-.25,0);return g};
const sway={value:0};
function leafMaterial(map){const m=new THREE.MeshLambertMaterial({map,vertexColors:true,side:THREE.DoubleSide,alphaTest:.42,alphaToCoverage:true});
  m.onBeforeCompile=s=>{s.uniforms.time=sway;s.vertexShader="uniform float time;\n"+s.vertexShader.replace("#include <begin_vertex>","#include <begin_vertex>\n{float f=instanceMatrix[3].x*.3+instanceMatrix[3].z*.2;float k=position.y*.006;transformed.x+=sin(time*1.3+f+position.y)*k;transformed.z+=cos(time*1.1+f*1.7+position.x)*k;}");
    // Both sides of a leaf card are lit as the outside of the crown.
    s.fragmentShader=s.fragmentShader.replace("#include <normal_fragment_begin>","vec3 normal=normalize(vNormal);vec3 nonPerturbedNormal=normal;float faceDirection=1.;")};return m}
export const tick=t=>{sway.value=t};
// Species: geometry for nearby trees and a picture of it for the rest.
export function makeSpecies(renderer){
  const oak=leafTexture(72),dark=leafTexture(88),pine=needleTexture(),bark=new THREE.MeshLambertMaterial({color:0x4d4136}),pineBark=new THREE.MeshLambertMaterial({color:0x56463a});
  const list=[{leaves:broadleaf(3,5.4,2.9,2.7,150),map:oak,trunk:trunk(4.4,.3),bark,h:9,w:8},{leaves:broadleaf(8,3.1,2.3,1.9,120),map:dark,trunk:trunk(2.4,.26),bark,h:6,w:6.4},
    {leaves:conifer(5,13,2.2,2.6),map:pine,trunk:trunk(11.6,.22),bark:pineBark,h:13.6,w:6.6},{leaves:conifer(9,9.5,.7,2.3),map:pine,trunk:trunk(8.2,.19),bark:pineBark,h:10,w:6}];
  for(const s of list){s.material=leafMaterial(s.map);
    const scene=new THREE.Scene(),a=new THREE.Mesh(s.leaves,new THREE.MeshBasicMaterial({map:s.map,vertexColors:true,side:THREE.DoubleSide,alphaTest:.3,toneMapped:false})),b=new THREE.Mesh(s.trunk,new THREE.MeshBasicMaterial({color:s.bark.color,toneMapped:false}));scene.add(a,b);
    const cam=new THREE.OrthographicCamera(-s.w/2,s.w/2,s.h-.2,-.2,.1,60);cam.position.set(0,0,30);
    const rt=new THREE.WebGLRenderTarget(256,256,{type:THREE.HalfFloatType,generateMipmaps:true,minFilter:THREE.LinearMipmapLinearFilter,samples:4}),old=renderer.getClearColor(new THREE.Color()),oa=renderer.getClearAlpha();
    renderer.setClearColor(0x2c3a1c,0);renderer.setRenderTarget(rt);renderer.clear();renderer.render(scene,cam);renderer.setRenderTarget(null);renderer.setClearColor(old,oa);s.picture=rt.texture;s.target=rt}
  return list}
// Trees drawn as a picture that always faces the camera; they vanish where the real ones are.
export function pictureMaterial(s,near,grow){const m=new THREE.MeshLambertMaterial({map:s.picture,alphaTest:.36,alphaToCoverage:true,side:THREE.DoubleSide});
  m.onBeforeCompile=q=>{q.uniforms.near=near;q.uniforms.size={value:new THREE.Vector3(s.w,s.h,grow)};
    q.vertexShader="uniform vec3 near;uniform vec3 size;\n"+q.vertexShader
      .replace("#include <defaultnormal_vertex>",`vec3 ip=(modelMatrix*vec4(instanceMatrix[3].xyz,1.)).xyz;float is=length(instanceMatrix[1].xyz)*size.z;
        vec3 toC=cameraPosition-ip;toC.y=0.;toC=normalize(toC);vec3 rt=vec3(toC.z,0.,-toC.x);if(distance(ip.xz,near.xy)<near.z)is=0.;
        vec3 wp=ip+(rt*position.x*size.x+vec3(0.,1.,0.)*(position.y*size.y-.2))*is;
        vec3 transformedNormal=(viewMatrix*vec4(normalize(rt*position.x*1.7+vec3(0.,position.y*1.1-.1,0.)+toC*.55),0.)).xyz;`)
      .replace("#include <project_vertex>","vec4 mvPosition=viewMatrix*vec4(wp,1.);gl_Position=projectionMatrix*mvPosition;");
    q.fragmentShader=q.fragmentShader.replace("#include <normal_fragment_begin>","vec3 normal=normalize(vNormal);vec3 nonPerturbedNormal=normal;float faceDirection=1.;")};
  m.customProgramCacheKey=()=>"picture";return m}
export function grassTuft(){const[c,g]=canvas(128);for(let i=0;i<46;i++){const x=10+random(i,1)*108,h=50+random(i,2)*72,b=(random(i,3)-.5)*40;g.fillStyle=`hsl(${62+random(i,4)*24},28%,${48+random(i,5)*32}%)`;g.beginPath();g.moveTo(x-2.6,128);g.quadraticCurveTo(x-1+b*.2,128-h*.6,x+b,128-h);g.quadraticCurveTo(x+2+b*.2,128-h*.6,x+2.6,128);g.fill()}
  const map=cutout(c,g,150,150,105),l=[];for(let i=0;i<3;i++){const a=i*1.05,u=V(Math.cos(a)*.62,0,Math.sin(a)*.62);l.push({a:u,b:V(0,.42,0),o:u.clone().multiplyScalar(-.5),n:()=>V(0,1,0),s:q=>q.y>.1?1:.55})}
  const m=leafMaterial(map);m.alphaTest=.35;return{geometry:cards(l),material:m}}
export function stone(){const g=new THREE.IcosahedronGeometry(.5,2),p=g.attributes.position;for(let i=0;i<p.count;i++){const v=V(p.getX(i),p.getY(i),p.getZ(i)),k=.75+.3*Math.sin(v.x*7+1)*Math.sin(v.y*6+2)+.22*Math.sin(v.z*9+v.x*5);p.setXYZ(i,v.x*k,v.y*k*.7,v.z*k)}g.computeVertexNormals();return{geometry:g,material:new THREE.MeshStandardMaterial({color:0xffffff,roughness:.95,flatShading:true})}}

/* ---------- buildings ---------- */
export const buildingMaterials=()=>[new THREE.MeshStandardMaterial({map:facadeTexture(),vertexColors:true,roughness:.85}),new THREE.MeshStandardMaterial({map:roofTexture(),vertexColors:true,roughness:.9,side:THREE.DoubleSide})];
const WALLS=[[.74,.66,.52],[.72,.71,.66],[.6,.5,.38],[.5,.46,.4],[.78,.75,.68],[.66,.5,.38]];
// Each building: {ring:[[x,z]…], base, height}. Small ones get a pitched roof with its ridge along the long side.
export function buildingGeometry(list){const W={p:[],u:[],c:[],i:[]},R={p:[],u:[],c:[],i:[]};
  const quad=(t,a,b,c,d,u,col)=>{const k=t.p.length/3;t.p.push(...a,...b,...c,...d);t.u.push(...u);for(let i=0;i<4;i++)t.c.push(...col);t.i.push(k,k+1,k+2,k,k+2,k+3)};
  for(const b of list){let q=b.ring,area=0;for(let i=0;i<q.length;i++){const n=q[(i+1)%q.length];area+=q[i][0]*n[1]-n[0]*q[i][1]}if(area>0)q=q.slice().reverse();area=Math.abs(area)/2;if(area<6)continue;
    const cx=q.reduce((s,p)=>s+p[0],0)/q.length,cz=q.reduce((s,p)=>s+p[1],0)/q.length,seed=Math.round(cx*3+cz*7),col=WALLS[Math.floor(random(seed,1)*WALLS.length)],top=b.base+b.height,foot=b.base-3;
    let best=0,ax=1,az=0;for(let i=0;i<q.length;i++){const n=q[(i+1)%q.length],l=Math.hypot(n[0]-q[i][0],n[1]-q[i][1]);if(l>best){best=l;ax=(n[0]-q[i][0])/l;az=(n[1]-q[i][1])/l}
      const k=Math.max(1,Math.round(l/5.4)),f=Math.max(1,Math.round(b.height/3)),e=l<2.4?0:k;quad(W,[q[i][0],b.base,q[i][1]],[q[i][0],top,q[i][1]],[n[0],top,n[1]],[n[0],b.base,n[1]],[0,0,0,f/2,e,f/2,e,0],col);
      quad(W,[q[i][0],foot,q[i][1]],[q[i][0],b.base,q[i][1]],[n[0],b.base,n[1]],[n[0],foot,n[1]],[0,0,0,.02,.02,.02,.02,0],col.map(v=>v*.7))}
    if(area<520&&q.length<14){let m=0,w=0;for(const p of q){m=Math.max(m,Math.abs((p[0]-cx)*ax+(p[1]-cz)*az));w=Math.max(w,Math.abs(-(p[0]-cx)*az+(p[1]-cz)*ax))}const ridge=Math.max(0,m-w*.55),up=Math.min(4,w*.55),tone=.8+.35*random(seed,3),rc=[tone,tone*.95,tone*.9];
      const edge=p=>[cx+(p[0]-cx)*1.07,top-.12,cz+(p[1]-cz)*1.07],apex=p=>{const t=Math.max(-ridge,Math.min(ridge,(p[0]-cx)*ax+(p[1]-cz)*az));return[cx+ax*t,top+up,cz+az*t]};
      for(let i=0;i<q.length;i++){const a=q[i],n=q[(i+1)%q.length],l=Math.hypot(n[0]-a[0],n[1]-a[1])/3;quad(R,edge(a),apex(a),apex(n),edge(n),[0,0,0,w/3,l,w/3,l,0],rc)}}
    else{const s=q.map(p=>new THREE.Vector2(p[0],p[1]));const k=R.p.length/3;for(const p of q){R.p.push(p[0],top,p[1]);R.u.push(.02,.02);R.c.push(.95,1.25,1.4)}for(const t of THREE.ShapeUtils.triangulateShape(s,[]))R.i.push(k+t[0],k+t[1],k+t[2])}}
  return[W,R].map(t=>{const g=new THREE.BufferGeometry();g.setAttribute("position",new THREE.Float32BufferAttribute(t.p,3));g.setAttribute("uv",new THREE.Float32BufferAttribute(t.u,2));g.setAttribute("color",new THREE.Float32BufferAttribute(t.c,3));g.setIndex(t.i);g.computeVertexNormals();return g})}

/* ---------- signs ---------- */
export function textPlane(w,h,draw,both){const[c,g]=canvas(512,Math.round(512*h/w));draw(g,c.width,c.height);return new THREE.Mesh(new THREE.PlaneGeometry(w,h),new THREE.MeshStandardMaterial({map:toTexture(c),roughness:.6,side:both?THREE.DoubleSide:THREE.FrontSide}))}
export function arch(text){const g=new THREE.Group(),m=new THREE.MeshStandardMaterial({color:0xffd21f,roughness:.45}),p=[V(-4.9,0,0),V(-4.9,4.6,0),V(-4.1,5.6,0),V(4.1,5.6,0),V(4.9,4.6,0),V(4.9,0,0)];
  const t=new THREE.Mesh(new THREE.TubeGeometry(new THREE.CatmullRomCurve3(p,false,"catmullrom",.15),60,.55,14),m);t.castShadow=true;g.add(t);
  for(const s of[1,-1]){const b=textPlane(7,1.2,(q,w,h)=>{q.fillStyle="#14161a";q.fillRect(0,0,w,h);q.fillStyle="#ffd21f";q.font=`700 ${h*.72}px Bahnschrift,"Segoe UI",sans-serif`;q.textAlign="center";q.textBaseline="middle";q.fillText(text,w/2,h*.54)});b.position.set(0,5.6,s*.6);if(s<0)b.rotation.y=Math.PI;g.add(b)}return g}

/* ---------- cyclist ---------- */
// Local axes: z forwards, y up, x to the left.
export function makeCyclist(){
  const g=new THREE.Group(),body=new THREE.Group();g.add(body);
  const M=(color,roughness=.5,metalness=0,o={})=>new THREE.MeshPhysicalMaterial({color,roughness,metalness,...o});
  const frame=M(0x15181d,.28,.35,{clearcoat:1,clearcoatRoughness:.08}),accent=M(0xffd21f,.35,.1,{clearcoat:1}),black=M(0x0d0e10,.7),rubber=M(0x141414,.9),steel=M(0xb9bec6,.28,1),skin=M(0xc68a68,.62),lycra=M(0x14161b,.72,0,{sheen:.6,sheenRoughness:.5}),white=M(0xf2f2ee,.45),lens=M(0x101820,.08,.6);
  const add=(geo,mat,p=body)=>{const m=new THREE.Mesh(geo,mat);m.castShadow=true;m.receiveShadow=true;p.add(m);return m};
  const tube=(a,b,r,mat,p,r2=r)=>{const d=b.clone().sub(a),m=add(new THREE.CylinderGeometry(r2,r,d.length(),12),mat,p);m.position.copy(a).addScaledVector(d,.5);m.quaternion.setFromUnitVectors(V(0,1,0),d.normalize());return m};
  const curve=(pts,r,mat,p)=>add(new THREE.TubeGeometry(new THREE.CatmullRomCurve3(pts),30,r,9),mat,p);
  const R=.34,rear=V(0,R,-.42),front=V(0,R,.6),bb=V(0,.275,-.01),seat=V(0,.8,-.17),headTop=V(0,.89,.42),headLow=V(0,.72,.47);
  tube(bb,seat,.016,frame);tube(headLow.clone().add(V(0,.03,-.01)),bb,.024,frame,body,.028);tube(seat.clone().add(V(0,-.03,.01)),headTop.clone().add(V(0,-.03,0)),.017,frame);tube(headLow,headTop,.021,accent);
  tube(seat,V(0,.97,-.225),.0135,black);for(const s of[-1,1]){tube(bb.clone().add(V(s*.03,0,0)),rear.clone().add(V(s*.065,0,0)),.0095,frame);tube(seat.clone().add(V(s*.012,-.05,.01)),rear.clone().add(V(s*.065,0,0)),.0075,frame)}
  const saddle=add(new THREE.SphereGeometry(1,20,12),black);saddle.scale.set(.068,.025,.135);saddle.position.set(0,.985,-.22);
  for(const[y,z,c]of[[.47,.17,white],[.52,-.085,accent]]){const b=add(new THREE.CapsuleGeometry(.035,.13,6,14),c);b.position.set(0,y,z);b.rotation.x=z>0?.78:-.28}
  const steer=new THREE.Group();steer.position.copy(headLow);body.add(steer);const S=(x,y,z)=>V(x,y,z).sub(headLow);
  for(const s of[-1,1]){tube(S(s*.03,.7,.475),S(s*.055,R,.6),.012,frame,steer,.008);curve([S(0,.95,.5),S(s*.16,.95,.505),S(s*.2,.95,.55),S(s*.208,.93,.62),S(s*.212,.84,.645),S(s*.215,.79,.58),S(s*.215,.785,.53)],.0145,black,steer);const h=add(new THREE.CapsuleGeometry(.017,.055,5,10),black,steer);h.position.copy(S(s*.209,.975,.63));h.rotation.x=.9}
  tube(S(0,.9,.42),S(0,.95,.5),.016,black,steer);const gps=add(new THREE.BoxGeometry(.05,.012,.08),black,steer);gps.position.copy(S(0,.972,.53));
  const wheel=(c,p)=>{const w=new THREE.Group();w.position.copy(c);p.add(w);const T=(r,t,m,sx=1)=>{const q=add(new THREE.TorusGeometry(r,t,10,56),m,w);q.rotation.y=Math.PI/2;return q};T(.326,.0145,rubber);
    const rim=add(new THREE.CylinderGeometry(.316,.316,.02,56,1,true),frame,w);rim.rotation.z=Math.PI/2;const inner=add(new THREE.CylinderGeometry(.272,.272,.02,56,1,true),frame,w);inner.rotation.z=Math.PI/2;
    for(const s of[-1,1]){const side=add(new THREE.RingGeometry(.272,.317,56),new THREE.MeshPhysicalMaterial({color:0x191c21,roughness:.3,clearcoat:1,side:THREE.DoubleSide}),w);side.rotation.y=Math.PI/2;side.position.x=s*.01}
    const pts=[];for(let i=0;i<20;i++){const a=i*Math.PI/10,s=i%2?1:-1;pts.push(s*.028,Math.cos(a+.25)*.02,Math.sin(a+.25)*.02,0,Math.cos(a)*.275,Math.sin(a)*.275)}w.add(new THREE.LineSegments(new THREE.BufferGeometry().setAttribute("position",new THREE.Float32BufferAttribute(pts,3)),new THREE.LineBasicMaterial({color:0x9ea4ac})));
    const hub=add(new THREE.CylinderGeometry(.018,.018,.08,12),steel,w);hub.rotation.z=Math.PI/2;return w};
  const rw=wheel(rear,body),fw=wheel(S(0,R,.6),steer);for(let i=0;i<7;i++){const c=add(new THREE.CylinderGeometry(.026+i*.0045,.026+i*.0045,.002,22),steel,rw);c.rotation.z=Math.PI/2;c.position.x=-.026-(6-i)*.0042}
  const crank=new THREE.Group();crank.position.copy(bb);body.add(crank);const ring=add(new THREE.TorusGeometry(.098,.0055,6,44),steel,crank);ring.rotation.y=Math.PI/2;ring.position.x=-.045;for(let i=0;i<4;i++){const a=i*Math.PI/2;tube(V(-.045,0,0),V(-.045,Math.cos(a)*.095,Math.sin(a)*.095),.008,black,crank)}
  const K=.172;tube(V(-.06,0,0),V(-.07,K,0),.012,black,crank,.009);tube(V(.06,0,0),V(.07,-K,0),.012,black,crank,.009);
  for(const[a,b]of[[.098,.04],[-.098,-.04]])tube(bb.clone().add(V(-.045,a,0)),rear.clone().add(V(-.045,b,0)),.0035,steel);

  /* rider */
  const torso=new THREE.Group();body.add(torso);const spine=[[-.25,.985,.15,.105],[-.215,1.06,.165,.118],[-.12,1.2,.15,.11],[.0,1.325,.168,.118],[.11,1.41,.186,.118],[.19,1.452,.15,.098],[.245,1.48,.075,.068],[.29,1.52,.056,.058]],N=28,pos=[],uv=[],ix=[];
  spine.forEach((q,i)=>{const a=spine[Math.max(0,i-1)],b=spine[Math.min(spine.length-1,i+1)],l=Math.hypot(b[0]-a[0],b[1]-a[1]),tz=(b[0]-a[0])/l,ty=(b[1]-a[1])/l;for(let k=0;k<=N;k++){const t=k/N*Math.PI*2-Math.PI/2,c=Math.cos(t),s=Math.sin(t);pos.push(Math.sign(c)*Math.abs(c)**.85*q[2],q[1]+tz*s*q[3],q[0]-ty*s*q[3]);uv.push(k/N,i/(spine.length-1));if(i&&k<N){const o=i*(N+1)+k,p=o-N-1;ix.push(p,p+1,o,o,p+1,o+1)}}});
  const tg=new THREE.BufferGeometry();tg.setAttribute("position",new THREE.Float32BufferAttribute(pos,3));tg.setAttribute("uv",new THREE.Float32BufferAttribute(uv,2));tg.setIndex(ix);tg.computeVertexNormals();
  const[jc,j]=canvas(1024);j.fillStyle="#ffd21f";j.fillRect(0,0,1024,1024);j.fillStyle="#14161a";j.fillRect(0,760,1024,264);j.fillRect(0,0,1024,120);j.fillStyle="#fff";j.fillRect(0,735,1024,25);j.fillStyle="#14161a";j.font='700 76px Bahnschrift,"Segoe UI",sans-serif';j.textAlign="center";j.fillText("CARDGIRUS",512,470);j.strokeStyle="rgba(0,0,0,.28)";j.lineWidth=4;j.strokeRect(390,610,244,110);j.beginPath();j.moveTo(471,610);j.lineTo(471,720);j.moveTo(553,610);j.lineTo(553,720);j.stroke();
  const jersey=new THREE.MeshPhysicalMaterial({map:toTexture(jc),roughness:.68,sheen:.4,side:THREE.DoubleSide});add(tg,jersey,torso);const hips=add(new THREE.SphereGeometry(1,20,14),lycra,torso);hips.scale.set(.158,.115,.125);hips.position.set(0,1.02,-.235);
  const head=new THREE.Group();head.position.set(0,1.6,.345);torso.add(head);const face=add(new THREE.SphereGeometry(.1,24,18),skin,head);face.scale.set(.82,1.12,.96);
  const hel=add(new THREE.SphereGeometry(.128,28,16,0,7,0,Math.PI*.54),white,head);hel.scale.set(.9,.95,1.2);hel.position.set(0,.022,-.012);hel.rotation.x=.12;for(let i=-2;i<=2;i++){const v=add(new THREE.CapsuleGeometry(.0085,.15,4,8),black,head);v.position.set(i*.036,.135-Math.abs(i)*.012,-.02);v.rotation.x=Math.PI/2+.1}
  const glasses=add(new THREE.SphereGeometry(.094,20,8,0,Math.PI,Math.PI*.4,Math.PI*.17),lens,head);glasses.scale.set(.93,1.1,1.08);
  const limb=(r,mat)=>{const p=r.map((v,i)=>new THREE.Vector2(v,i/(r.length-1)));const m=add(new THREE.LatheGeometry(p,14),mat,torso);return(a,b)=>{const d=b.clone().sub(a),l=d.length();m.position.copy(a);m.scale.set(1,l,1);m.quaternion.setFromUnitVectors(V(0,1,0),d.divideScalar(l))}};
  const joint=(r,mat)=>{const m=add(new THREE.SphereGeometry(r,14,10),mat,torso);return p=>m.position.copy(p)};
  const bend=(a,b,l1,l2,hint)=>{const d=b.clone().sub(a),l=Math.min(d.length(),l1+l2-.002);d.normalize();const x=(l1*l1-l2*l2+l*l)/(2*l),h=Math.sqrt(Math.max(0,l1*l1-x*x));return a.clone().addScaledVector(d,x).addScaledVector(hint.clone().addScaledVector(d,-hint.dot(d)).normalize(),h)};
  const sides=[-1,1].map(s=>{const shoe=add(new THREE.CapsuleGeometry(.036,.17,6,12),white,torso);shoe.scale.set(1,1,.9);
    return{s,hip:V(s*.085,1.01,-.215),shoulder:V(s*.172,1.405,.115),hand:V(s*.209,1.0,.6),short:limb([.088,.092,.087,.078,.069,.064],lycra),thigh:limb([.063,.06,.056,.053],skin),knee:joint(.0535,skin),calf:limb([.052,.056,.059,.053,.043,.035],skin),sock:limb([.0365,.0365,.04],white),shoe,
      sleeve:limb([.062,.06,.055,.05],jersey),arm:limb([.041,.04,.039],skin),elbow:joint(.039,skin),fore:limb([.039,.04,.034,.027],skin),glove:joint(.036,black),cap:joint(.066,accent)}});
  let wa=0,ca=0,stand=0,lean=0,st=0;
  const pose=()=>{crank.rotation.x=ca;const bob=Math.sin(ca)*stand;torso.position.set(bob*.05,stand*.07,stand*.16);torso.rotation.z=-bob*.03;
    for(const q of sides){const a=ca+(q.s>0?Math.PI:0),off=torso.position,foot=V(q.s*.11,bb.y+Math.cos(a)*K,bb.z+Math.sin(a)*K).sub(off),tilt=.28+.22*Math.sin(a),ankle=foot.clone().add(V(-q.s*.01,.085+.05*tilt,-.115));
      const knee=bend(q.hip,ankle,.445,.445,V(q.s*.06,.35,1)),mid=q.hip.clone().lerp(knee,.68);q.short(q.hip,mid);q.thigh(mid,knee);q.knee(knee);const low=knee.clone().lerp(ankle,.72);q.calf(knee,low);q.sock(low,ankle);
      q.shoe.position.copy(foot).add(V(0,.032,-.03));q.shoe.rotation.x=Math.PI/2+tilt*.55;
      const hand=q.hand.clone().sub(off),el=bend(q.shoulder,hand,.3,.29,V(q.s*.75,-.6,-.35)),m=q.shoulder.clone().lerp(el,.62);q.cap(q.shoulder);q.sleeve(q.shoulder,m);q.arm(m,el);q.elbow(el);q.fore(el,hand);q.glove(hand)}};
  pose();
  return{group:g,body,head,steer,update(dt,{speed,rpm,grade,turn}){const k=Math.min(1,dt*3);wa+=speed*dt/R;ca+=rpm/60*Math.PI*2*dt;wa%=Math.PI*2;ca%=Math.PI*2;stand+=((grade>9&&rpm>25&&speed>1?1:0)-stand)*Math.min(1,dt*2);
    lean+=(Math.max(-.5,Math.min(.5,Math.atan(speed*speed*turn/9.81)))-lean)*k;st+=(Math.max(-.5,Math.min(.5,turn*1.05))-st)*k;
    rw.rotation.x=fw.rotation.x=wa;steer.rotation.y=st;body.rotation.z=-lean+Math.sin(ca)*.07*stand+Math.sin(ca)*.006;head.rotation.y=st*.6;head.rotation.z=lean*.5;pose()}}}
