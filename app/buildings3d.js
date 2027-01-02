// Buildings of the 3D world. Each one is built from its real outline, its floors, year and use (Spanish cadastre, where there is one)
// or only its outline and height (OpenStreetMap), and the colour its roof has in the aerial photo.
import * as THREE from "./three.module.js";
import {random} from "./props3d.js";

export const FLOOR=3;
const BAY=2.8,clamp=(v,a,b)=>Math.max(a,Math.min(b,v));
const OLD=0,BRICK=1,MODERN=2,SHED=3,OFFICE=4,STYLES=5;

/* ---------- Spanish cadastre ---------- */
// INSPIRE answers in GML: "parts" has the outline and floors of each volume, "buildings" the year, use and condition of the whole.
// Coordinates stay as they come. Returns [{rings:[outer,…holes],floors,year,use,ruin}].
export function parseCadastre(parts,buildings){
  const value=(s,n)=>s.match(new RegExp(`<(?:[\\w-]+:)?${n}(?:\\s[^>]*)?>([^<]*)<`))?.[1].trim(),
    features=(s,n)=>s.match(new RegExp(`<([\\w-]+:)?${n}\\s[^>]*gml:id=[^]*?</\\1${n}>`,"g"))||[],
    id=s=>(s.match(/gml:id="([^"]*)"/)?.[1]||"").split(".").pop().split("_")[0],about=new Map(),out=[];
  for(const f of features(buildings,"Building")){const year=parseInt(value(f,"beginning"),10);about.set(id(f),{year:year>1000?year:null,use:value(f,"currentUse")||"",ruin:/ruin/.test(value(f,"conditionOfConstruction")||"")})}
  for(const f of features(parts,"BuildingPart")){const floors=parseInt(value(f,"numberOfFloorsAboveGround"),10);if(!(floors>0))continue;   // 0: courtyards and basements
    for(const patch of f.match(/<gml:(PolygonPatch|Polygon)\b[^]*?<\/gml:\1>/g)||[]){
      const rings=[...patch.matchAll(/<gml:posList[^>]*>([^<]*)</g)].map(m=>{const v=m[1].trim().split(/\s+/).map(Number),r=[];for(let i=0;i+1<v.length;i+=2)r.push([v[i],v[i+1]]);
        if(r.length>1&&r[0][0]===r.at(-1)[0]&&r[0][1]===r.at(-1)[1])r.pop();return r}).filter(r=>r.length>2&&r.every(p=>Number.isFinite(p[0])&&Number.isFinite(p[1])));
      if(rings.length)out.push({rings,floors,year:null,use:"",ruin:false,...about.get(id(f))})}}
  return out}

// Latitude and longitude to EPSG:25830 (UTM zone 30 on GRS80), the system of the requests. Good to centimetres in the whole peninsula.
export function toUtm(la,lo){const a=6378137,f=1/298.257222101,e=f*(2-f),q=e/(1-e),p=la*Math.PI/180,s=Math.sin(p),c=Math.cos(p),n=a/Math.sqrt(1-e*s*s),t=(s/c)**2,g=q*c*c,A=(lo+3)*Math.PI/180*c,
    m=a*((1-e/4-3*e*e/64-5*e**3/256)*p-(3*e/8+3*e*e/32+45*e**3/1024)*Math.sin(2*p)+(15*e*e/256+45*e**3/1024)*Math.sin(4*p)-35*e**3/3072*Math.sin(6*p));
  return[500000+.9996*n*(A+(1-t+g)*A**3/6+(5-18*t+t*t+72*g-58*q)*A**5/120),.9996*(m+n*s/c*(A*A/2+(5-t+9*g+4*g*g)*A**4/24+(61-58*t+t*t+600*g-330*q)*A**6/720))]}
// From that system to local metres, for a small area: corners are its [north-west, north-east, south-west] in UTM, size is its side.
export function fromUtm([o,e,s],size){const a=e[0]-o[0],b=e[1]-o[1],c=s[0]-o[0],d=s[1]-o[1],k=a*d-b*c;return(x,y)=>{x-=o[0];y-=o[1];return[(x*d-y*c)/k*size,(a*y-b*x)/k*size]}}

/* ---------- plane geometry ---------- */
export const ringArea=q=>{let s=0;for(let i=0;i<q.length;i++){const n=q[(i+1)%q.length];s+=q[i][0]*n[1]-n[0]*q[i][1]}return s/2};
export const inside=(q,x,z)=>{let r=false;for(let i=0,j=q.length-1;i<q.length;j=i++)if(q[i][1]>z!==q[j][1]>z&&x<(q[j][0]-q[i][0])*(z-q[i][1])/(q[j][1]-q[i][1])+q[i][0])r=!r;return r};
const covers=(b,x,z)=>x>=b.box[0]&&x<=b.box[2]&&z>=b.box[1]&&z<=b.box[3]&&inside(b.rings[0],x,z)&&!b.rings.slice(1).some(h=>inside(h,x,z));
// Smallest rectangle around a ring: centre, direction of the long side, length and width.
function rectangle(q){let best=null;for(let i=0;i<q.length;i++){const n=q[(i+1)%q.length],l=Math.hypot(n[0]-q[i][0],n[1]-q[i][1]);if(l<.5)continue;const a=(n[0]-q[i][0])/l,b=(n[1]-q[i][1])/l;let t0=1e9,t1=-1e9,d0=1e9,d1=-1e9;
    for(const p of q){const t=p[0]*a+p[1]*b,d=-p[0]*b+p[1]*a;t0=Math.min(t0,t);t1=Math.max(t1,t);d0=Math.min(d0,d);d1=Math.max(d1,d)}
    const s=(t1-t0)*(d1-d0);if(!best||s<best.s-.01){const t=(t0+t1)/2,d=(d0+d1)/2;best={s,x:t*a-d*b,z:t*b+d*a,a,b,l:t1-t0,w:d1-d0}}}
  return best&&best.w>best.l?{...best,a:-best.b,b:best.a,l:best.w,w:best.l}:best}
// Part of a ring where f≥0, f being linear.
function cut(q,f){const o=[];for(let i=0;i<q.length;i++){const a=q[i],b=q[(i+1)%q.length],u=f(a),v=f(b);if(u>=0)o.push(a);if(u>=0!==v>=0){const k=u/(u-v);o.push([a[0]+(b[0]-a[0])*k,a[1]+(b[1]-a[1])*k])}}return o}
// Moves each side outwards its own distance (positive area rings).
function grow(q,by){const n=q.length,L=q.map((a,i)=>{const b=q[(i+1)%n],l=Math.hypot(b[0]-a[0],b[1]-a[1])||1,x=(b[0]-a[0])/l,z=(b[1]-a[1])/l;return{x,z,px:a[0]+z*by[i],pz:a[1]-x*by[i]}});
  return q.map((p,i)=>{const a=L[(i+n-1)%n],b=L[i],c=a.x*b.z-a.z*b.x,m=Math.max(by[i],by[(i+n-1)%n]);if(Math.abs(c)<.2)return[p[0]+b.z*m,p[1]-b.x*m];
    const t=((b.px-a.px)*b.z-(b.pz-a.pz)*b.x)/c,x=a.px+a.x*t,z=a.pz+a.z*t;return Math.hypot(x-p[0],z-p[1])>m*2.5?[p[0]+b.z*m,p[1]-b.x*m]:[x,z]})}

/* ---------- what each building looks like ---------- */
export function styleOf({use,year,floors,area}){
  if(/agric|industr/.test(use))return SHED;
  if(/office|public|retail/.test(use))return year&&year<1940?OLD:OFFICE;
  if(year?year<1945:floors<3)return OLD;
  return(year||1970)<1986&&(floors>2||area>400)?BRICK:MODERN}
// Colours of the walls, as they are seen (sRGB).
const WALLS=[[[226,214,190],[214,196,160],[236,232,222],[176,164,146],[205,178,140],[190,180,164]],[[168,118,94],[182,136,108],[154,106,86],[204,176,142],[190,154,126]],[[238,234,224],[226,208,178],[214,186,150],[204,140,108],[232,222,204]],[[206,204,196],[188,186,180],[220,212,192],[170,178,176]],[[214,212,206],[188,178,164],[228,224,214],[172,124,98]]];
const linear=v=>(v/=255)<=.04045?v/12.92:((v+.055)/1.055)**2.4,colour=c=>c.map(linear);

// Prepares a list of {rings,floor (height of the ground floor),foot,height,year,use,roof:[r,g,b] of the photo or null}, in metres.
// "ghost" buildings are not drawn: they belong to the next tile, but hide the walls they touch.
export function prepareBuildings(list){const grid=new Map(),G=24,out=[];
  for(const b of list){const rings=b.rings.map((r,i)=>ringArea(r)>0===!i?r:r.slice().reverse()),q=rings[0],area=ringArea(q);if(area<5)continue;
    const xs=q.map(p=>p[0]),zs=q.map(p=>p[1]),box=[Math.min(...xs),Math.min(...zs),Math.max(...xs),Math.max(...zs)],cx=(box[0]+box[2])/2,cz=(box[1]+box[3])/2,floors=Math.max(1,Math.round(b.height/FLOOR));
    const B={...b,rings,area,box,floors,cx,cz,top:b.floor+b.height,seed:Math.round(cx*3+cz*7)};B.style=styleOf(B);out.push(B);
    for(let i=Math.floor(box[0]/G-.05);i<=Math.floor(box[2]/G+.05);i++)for(let j=Math.floor(box[1]/G-.05);j<=Math.floor(box[3]/G+.05);j++){const k=i+"/"+j;if(!grid.has(k))grid.set(k,[]);grid.get(k).push(B)}}
  // Height of what stands at a point next to a building; -Infinity if nothing does.
  const beside=(b,x,z)=>{let h=-Infinity;for(const o of grid.get(Math.floor(x/G)+"/"+Math.floor(z/G))||[])if(o!==b&&o.top>h&&covers(o,x,z))h=o.top;return h};
  for(const b of out)if(!b.ghost)b.beside=beside;
  return out.filter(b=>!b.ghost)}

// Sides of a ring split where the neighbour changes: {a,b,hidden: height up to which another building covers it}.
function sides(b,ring){const out=[];ring.forEach((p,i)=>{const q=ring[(i+1)%ring.length],l=Math.hypot(q[0]-p[0],q[1]-p[1]);if(l<.05)return;const nx=(q[1]-p[1])/l,nz=-(q[0]-p[0])/l,n=Math.max(1,Math.round(l/3)),at=k=>[p[0]+(q[0]-p[0])*k/n,p[1]+(q[1]-p[1])*k/n];let last=null;
    for(let k=0;k<n;k++){const m=at(k+.5),h=b.beside(b,m[0]+nx*.6,m[1]+nz*.6),e=at(k+1);if(last&&last.hidden===h)last.b=e;else out.push(last={a:k?last.b:p,b:e,hidden:h,side:i})}last.b=q});return out}

// Two geometries: walls and roofs, with the positions relative to the tile.
export function buildingGeometry(list){const W={p:[],n:[],c:[],f:[],i:[]},R={p:[],n:[],c:[],u:[],i:[]};
  // Walls go from y0 to the height given at each end. f: bays, floors, style, and floors with windows.
  const wall=(a,c,y0,ya,yc,b,windows,col,u0=0,u1=null)=>{if(ya<=y0+.02&&yc<=y0+.02)return;const l=Math.hypot(c[0]-a[0],c[1]-a[1]),nx=(c[1]-a[1])/l,nz=-(c[0]-a[0])/l,k=W.p.length/3,v=y=>(y-b.floor)/b.step;u1??=l/BAY;
    W.p.push(a[0],y0,a[1],c[0],y0,c[1],c[0],Math.max(y0,yc),c[1],a[0],Math.max(y0,ya),a[1]);for(let i=0;i<4;i++){W.n.push(nx,0,nz);W.c.push(...col)}
    for(const[u,y]of[[u0,y0],[u1,y0],[u1,Math.max(y0,yc)],[u0,Math.max(y0,ya)]])W.f.push(u,v(y),b.style,windows);W.i.push(k,k+2,k+1,k,k+3,k+2)};
  const roof=(q,holes,h,uv,col)=>{if(q.length<3)return;const t=THREE.ShapeUtils.triangulateShape([q,...holes][0].map(p=>new THREE.Vector2(...p)),holes.map(r=>r.map(p=>new THREE.Vector2(...p)))),all=[q,...holes].flat(),k=R.p.length/3;
    // The plane of the roof gives its normal.
    const e=.5,[x,z]=all[0],g=h.plane||(()=>0),nx=-(g(x+e,z)-g(x-e,z)),nz=-(g(x,z+e)-g(x,z-e)),l=Math.hypot(nx,1,nz);
    for(const p of all){R.p.push(p[0],h.y+g(p[0],p[1]),p[1]);R.n.push(nx/l,1/l,nz/l);R.c.push(...col);R.u.push(...uv(p))}
    for(const[a,b,c]of t){const s=(all[b][0]-all[a][0])*(all[c][1]-all[a][1])-(all[c][0]-all[a][0])*(all[b][1]-all[a][1]);s>0?R.i.push(k+a,k+c,k+b):R.i.push(k+a,k+b,k+c)}};
  for(const b of list){const outer=b.rings[0],holes=b.rings.slice(1),r=rectangle(outer);if(!r)continue;const S=sides(b,outer),shed=b.style===SHED,fill=b.area/r.s;
    b.step=b.height/b.floors;const tone=.88+.2*random(b.seed,2),palette=WALLS[b.style],col=colour(palette[Math.floor(random(b.seed,1)*palette.length)]).map(v=>v*tone*(b.ruin?.7:1));
    const photo=b.roof,tiled=photo?photo[0]>photo[2]*1.16&&photo[0]>photo[1]*1.04:b.floors<4,grey=photo&&colour(photo).reduce((s,v)=>s+v/3,0),rc=photo?colour(photo).map(v=>Math.max(.01,grey+(v-grey)*(tiled?1.7:1.2))*(tiled?.95:1)):colour(tiled?[172,112,82]:[150,148,142]).map(v=>v*tone);
    const pitched=!b.ruin&&!holes.length&&fill>.68&&b.area>14&&(shed?r.w<45:r.w<17&&(tiled||b.floors<3&&!photo));
    let edge=()=>b.top,kink=null;
    if(!pitched)roof(outer,holes,{y:b.top},()=>[.03,.03],rc);
    else{
      // In a terrace the ridge follows the street: across the walls shared with the neighbours.
      let along=0,across=0;for(const s of S)if(s.hidden>b.top-FLOOR*1.2){const x=s.b[0]-s.a[0],z=s.b[1]-s.a[1];along+=Math.abs(x*r.a+z*r.b);across+=Math.abs(-x*r.b+z*r.a)}
      const turn=along>across+r.l*.5&&r.l<20,a=turn?-r.b:r.a,c=turn?r.a:r.b,w=turn?r.l:r.w,len=turn?r.w:r.l,slope=shed?.16:.36,d=(x,z)=>-(x-r.x)*c+(z-r.z)*a,t=(x,z)=>(x-r.x)*a+(z-r.z)*c;
      const hip=!shed&&!along&&!across&&fill>.93&&len>=w&&random(b.seed,6)<.55,by=outer.map((_,i)=>S.some(s=>s.side===i&&s.hidden>-Infinity)?0:shed?.15:.4),q=grow(outer,by),tint=rc;
      const planes=[1,-1].map(s=>({g:(x,z)=>slope*(w/2-s*d(x,z)),uv:p=>[t(p[0],p[1])/3,d(p[0],p[1])/3]}));if(hip)for(const s of[1,-1])planes.push({g:(x,z)=>slope*(len/2-s*t(x,z)),uv:p=>[d(p[0],p[1])/3,t(p[0],p[1])/3]});
      planes.forEach((m,i)=>{let part=q;planes.forEach((o,j)=>{if(i!==j&&part.length>2)part=cut(part,p=>o.g(...p)-m.g(...p))});if(part.length>2)roof(part,[],{y:b.top,plane:m.g},shed?()=>[.03,.03]:m.uv,tint)});
      const height=(x,z)=>Math.min(...planes.map(m=>m.g(x,z)));
      if(!hip){edge=p=>b.top+height(p[0],p[1]);kink=p=>d(p[0],p[1])}
      // Edge of the roof, so that it has some thickness.
      q.forEach((p,i)=>{if(!by[i])return;const n=q[(i+1)%q.length],points=[p,n],u=d(...p),v=d(...n);if(!hip&&u*v<0){const f=u/(u-v);points.splice(1,0,[p[0]+(n[0]-p[0])*f,p[1]+(n[1]-p[1])*f])}
        for(let j=0;j<points.length-1;j++){const[x,y]=[points[j],points[j+1]],l=Math.hypot(y[0]-x[0],y[1]-x[1]);if(l<.05)continue;const k=R.p.length/3,hx=b.top+height(...x),hy=b.top+height(...y);R.p.push(x[0],hx-.2,x[1],y[0],hy-.2,y[1],y[0],hy,y[1],x[0],hx,x[1]);for(let e=0;e<4;e++){R.n.push((y[1]-x[1])/l,0,-(y[0]-x[0])/l);R.c.push(...tint.map(v=>v*.7));R.u.push(.03,.03)}R.i.push(k,k+2,k+1,k,k+3,k+2)}});
      if(!shed&&b.area>45&&random(b.seed,7)<.7){const u=(random(b.seed,8)-.5)*len*.5,v=w*.16,x=r.x+a*u-c*v,z=r.z+c*u+a*v,s=.35,y=b.top+slope*w/2,Q=[[x-s,z-s],[x+s,z-s],[x+s,z+s],[x-s,z+s]],keep={floor:b.floor,step:b.step,style:OLD};
        if(inside(outer,x,z)){Q.forEach((p,i)=>wall(p,Q[(i+1)%4],y-1.2,y+.7,y+.7,keep,0,col));roof(Q,[],{y:y+.7},()=>[.03,.03],[.05,.045,.04])}}}
    for(const s of[...S,...holes.flatMap(h=>sides(b,h))]){const l=Math.hypot(s.b[0]-s.a[0],s.b[1]-s.a[1]),party=s.hidden>-Infinity,y0=party?Math.max(b.foot,s.hidden-.4):b.foot,bays=l<1.9?0:Math.max(1,Math.round(l/(shed?4.5:BAY))),windows=party||!bays||b.ruin?0:b.floors,shift=Math.floor(random(b.seed,s.side+20)*4);
      const u=f=>bays?shift+f*bays:f*l/BAY,A=kink?kink(s.a):1,B=kink?kink(s.b):1;
      if(A*B<0){const f=A/(A-B),m=[s.a[0]+(s.b[0]-s.a[0])*f,s.a[1]+(s.b[1]-s.a[1])*f];wall(s.a,m,y0,edge(s.a),edge(m),b,windows,col,u(0),u(f));wall(m,s.b,y0,edge(m),edge(s.b),b,windows,col,u(f),u(1))}
      else wall(s.a,s.b,y0,edge(s.a),edge(s.b),b,windows,col,u(0),u(1))}}
  return[W,R].map((t,k)=>{if(!t.i.length)return null;const g=new THREE.BufferGeometry(),add=(n,v,s)=>g.setAttribute(n,new THREE.Float32BufferAttribute(v,s));add("position",t.p,3);add("normal",t.n,3);add("color",t.c,3);if(k)add("uv",t.u,2);else add("facade",t.f,4);g.setIndex(t.i);return g})}

/* ---------- textures ---------- */
// One layer per style and kind of floor (street, upper, blank wall): four bays wide and a floor high.
// Alpha is 1 where the colour of the wall applies and 0 on windows, doors and shutters.
function facades(){const W=1024,H=256,B=W/4,data=new Uint8Array(W*H*4*STYLES*3),make=()=>new OffscreenCanvas(W,H).getContext("2d",{willReadFrequently:true}),g=make(),m=make();
  const box=(c,x,y,w,h)=>{g.fillStyle=c;g.fillRect(x,y,w,h);m.fillRect(x,y,w,h)};
  const glass=(x,y,w,h,s)=>{const l=g.createLinearGradient(x,y,x+w*.4,y+h),v=random(x+y,s);l.addColorStop(0,v<.5?"#6f8799":"#4c6070");l.addColorStop(.5,"#27323c");l.addColorStop(1,"#12181d");box(l,x,y,w,h);if(v>.72)box("rgba(226,220,205,.75)",x,y,w,h*(.3+random(s,x)*.5))};   // some blinds are down
  const window=(x,y,w,h,frame,s)=>{g.fillStyle="rgba(0,0,0,.28)";g.fillRect(x-3,y-4,w+6,h+6);box(frame,x,y,w,h);const n=w>70?2:1,p=(w-5*(n+1))/n;for(let i=0;i<n;i++)glass(x+5+i*(p+5),y+5,p,h-10,s+i);g.fillStyle="rgba(255,255,255,.55)";g.fillRect(x-8,y+h,w+16,6);g.fillStyle="rgba(0,0,0,.2)";g.fillRect(x-8,y+h+6,w+16,4)};
  const base=(style,s)=>{g.fillStyle="#fff";g.fillRect(0,0,W,H);m.globalCompositeOperation="source-over";m.fillStyle="#fff";m.fillRect(0,0,W,H);m.fillStyle="#000";
    if(style===BRICK)for(let y=0;y<H;y+=8)for(let x=-20;x<W;x+=22){g.fillStyle=`rgba(${random(x,y+s)>.5?"60,20,10":"255,240,225"},${.03+.09*random(x+3,y)})`;g.fillRect(x+(y%16?11:0),y,21,7)}
    else if(style===SHED)for(let x=0;x<W;x+=16){g.fillStyle="rgba(0,0,0,.16)";g.fillRect(x,0,5,H);g.fillStyle="rgba(255,255,255,.4)";g.fillRect(x+6,0,4,H)}
    else for(let i=0;i<2600;i++){g.fillStyle=`rgba(${random(i,s)>.5?"80,66,48":"255,255,255"},.06)`;g.fillRect(random(i,s+1)*W,random(i,s+2)*H,4+random(i,s+3)*(style===OLD?34:12),3+random(i,s+4)*(style===OLD?16:6))}};
  const draw=[
    [()=>{for(let i=0;i<4;i++){const x=i*B;if(i===1){box("#5b4128",x+78,62,100,194);box("#3f2c1b",x+126,62,4,194);box("#4a3420",x+88,80,32,70);box("#4a3420",x+136,80,32,70)}else if(i!==3){window(x+88,84,76,96,"#e8e2d4",i);for(let k=0;k<7;k++)box("#2b2b2b",x+92+k*11,84,2,96)}}},   // barred windows, as in any village
     ()=>{for(let i=0;i<4;i++){const x=i*B+92;window(x,70,72,116,"#e8e2d4",i+9);if(i%2)for(const k of[-40,76]){box("#5d4a34",x+k,68,36,120);for(let y=74;y<184;y+=9)box("#46372a",x+k+4,y,28,3)}else{box("#222",x-16,182,104,4);for(let k=0;k<14;k++)box("#222",x-16+k*8,150,2,34)}}}],
    [()=>{for(let i=0;i<4;i++){const x=i*B;if(i===2){box("#7d8489",x+70,50,116,206);glass(x+78,58,48,198,3);glass(x+130,58,48,198,4)}else{box("#55595c",x+20,56,216,200);glass(x+28,78,200,150,i+5);box(["#8a3b32","#2f5a46","#35506f","#8a3b32"][i],x+20,40,216,32)}}},   // shops and the entrance
     ()=>{for(let i=0;i<4;i++){const x=i*B;if(i%2){g.fillStyle="rgba(0,0,0,.35)";g.fillRect(x+30,40,196,216);m.fillRect(x+30,40,196,120);box("#2e3338",x+30,40,196,120);window(x+60,52,136,120,"#d8d8d4",i+30);g.fillStyle="#ddd3c4";g.fillRect(x+22,164,212,80);g.fillStyle="rgba(0,0,0,.35)";g.fillRect(x+22,244,212,8)}else{window(x+74,72,108,104,"#d8d8d4",i+40);box("#cfcabd",x+79,77,98,20+30*random(i,8))}}}],
    [()=>{for(let i=0;i<4;i++){const x=i*B;if(i===0){box("#8d8f8e",x+18,64,220,192);for(let y=72;y<256;y+=18)box("#747776",x+18,y,220,3)}else if(i===2){box("#4a3a2e",x+84,58,88,198);glass(x+150,70,14,170,6)}else window(x+62,70,132,120,"#f0efea",i+50)}},
     ()=>{for(let i=0;i<4;i++){const x=i*B;if(i===1||i===2){window(x+52,48,152,192,"#f0efea",i+60);for(let k=0;k<18;k++)box("#5c6268",x+36+k*10.800,158,3,90);box("#5c6268",x+36,154,187,6)}else window(x+78,70,100,112,"#f0efea",i+70)}}],
    [()=>{for(let i=0;i<4;i++){const x=i*B;if(i===1){box("#6f7b80",x+14,24,228,232);for(let y=34;y<256;y+=22)box("#5d686d",x+14,y,228,3)}else if(i===3)window(x+60,60,136,54,"#8c9194",3)}},
     ()=>{for(let i=0;i<4;i+=2)window(i*B+36,84,184,60,"#8c9194",i+80)}],
    [()=>{for(let i=0;i<4;i++){const x=i*B;box("#3c4145",x+10,44,236,212);glass(x+16,52,110,200,i+90);glass(x+131,52,109,200,i+95)}},
     ()=>{for(let i=0;i<4;i++){box("#4a4f54",i*B,70,B,126);for(const k of[6,132])glass(i*B+k,76,118,114,i*3+k)}}]];
  for(let s=0;s<STYLES;s++)for(let k=0;k<3;k++){base(s,s*10+5);draw[s][k]?.();if(k===0){const l=g.createLinearGradient(0,H-60,0,H);l.addColorStop(0,"rgba(50,42,34,0)");l.addColorStop(1,"rgba(50,42,34,.4)");g.fillStyle=l;g.fillRect(0,H-60,W,60)}
    const a=g.getImageData(0,0,W,H).data,b=m.getImageData(0,0,W,H).data,o=(s*3+k)*W*H*4;
    for(let y=0;y<H;y++)for(let x=0;x<W;x++){const i=(y*W+x)*4,j=o+((H-1-y)*W+x)*4;data[j]=a[i];data[j+1]=a[i+1];data[j+2]=a[i+2];data[j+3]=b[i]}}
  const t=new THREE.DataArrayTexture(data,W,H,STYLES*3);t.colorSpace=THREE.SRGBColorSpace;t.wrapS=t.wrapT=THREE.RepeatWrapping;t.magFilter=THREE.LinearFilter;t.minFilter=THREE.LinearMipmapLinearFilter;t.generateMipmaps=true;t.anisotropy=8;t.needsUpdate=true;return t}
// Grey, because the colour comes from the photo. Its corner is flat: terraces use only that point.
function tiles(){const c=new OffscreenCanvas(256,256),g=c.getContext("2d");g.fillStyle="#999";g.fillRect(0,0,256,256);
  for(let y=0;y<16;y++)for(let x=0;x<16;x++){const v=190+random(x,y)*65|0;g.fillStyle=`rgb(${v},${v},${v})`;g.beginPath();g.roundRect(x*16+1,y*16,14,15,5);g.fill();g.fillStyle="rgba(0,0,0,.4)";g.fillRect(x*16,y*16+13,16,3)}
  g.fillStyle="#f0f0f0";g.fillRect(0,240,16,16);const t=new THREE.CanvasTexture(c);t.colorSpace=THREE.SRGBColorSpace;t.wrapS=t.wrapT=THREE.RepeatWrapping;t.anisotropy=8;return t}

export function buildingMaterials(){const map=facades(),walls=new THREE.MeshStandardMaterial({vertexColors:true,roughness:1});
  walls.onBeforeCompile=s=>{s.uniforms.facades={value:map};
    s.vertexShader="attribute vec4 facade;varying vec4 vFacade;\n"+s.vertexShader.replace("#include <begin_vertex>","#include <begin_vertex>\nvFacade=facade;");
    s.fragmentShader="varying vec4 vFacade;uniform mediump sampler2DArray facades;float wallMask;\n"+s.fragmentShader
      .replace("#include <color_fragment>",`float level=vFacade.y<-.001||vFacade.y>=vFacade.w-.001?2.:vFacade.y<1.?0.:1.;
        vec4 fc=texture(facades,vec3(vFacade.x*.25,vFacade.y,floor(vFacade.z+.5)*3.+level));wallMask=fc.a;
        diffuseColor.rgb*=fc.rgb*mix(vec3(1.),vColor.rgb,wallMask);`)
      .replace("#include <roughnessmap_fragment>","float roughnessFactor=mix(.22,.92,wallMask);")};
  walls.customProgramCacheKey=()=>"facades";walls.userData.textures=[map];
  return[walls,new THREE.MeshStandardMaterial({map:tiles(),vertexColors:true,roughness:.9,side:THREE.DoubleSide})]}
