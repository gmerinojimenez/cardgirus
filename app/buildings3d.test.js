"use strict";
// Tests for buildings3d.js. Optional, needs Node: node app/buildings3d.test.js
const fs=require("fs"),os=require("os"),path=require("path"),url=require("url");
let failures=0;const check=(ok,t)=>{console.log((ok?"ok   ":"FAIL ")+t);if(!ok)failures++},near=(a,b,e)=>Math.abs(a-b)<=e;
// Written by hand with the structure of the INSPIRE schema, not downloaded from the service.
const ring=l=>`<gml:LinearRing><gml:posList srsDimension="2" count="${l.length/2}">${l.join(" ")}</gml:posList></gml:LinearRing>`;
const part=(id,floors,outer,...holes)=>`<gml:featureMember><bu-ext2d:BuildingPart gml:id="ES.SDGC.BU.${id}"><bu-ext2d:geometry><bu-core2d:BuildingGeometry><bu-core2d:geometry><gml:Surface gml:id="S_${id}" srsName="urn:ogc:def:crs:EPSG::25830"><gml:patches><gml:PolygonPatch><gml:exterior>${ring(outer)}</gml:exterior>${holes.map(h=>`<gml:interior>${ring(h)}</gml:interior>`).join("")}</gml:PolygonPatch></gml:patches></gml:Surface></bu-core2d:geometry></bu-core2d:BuildingGeometry></bu-ext2d:geometry><bu-ext2d:numberOfFloorsAboveGround>${floors}</bu-ext2d:numberOfFloorsAboveGround></bu-ext2d:BuildingPart></gml:featureMember>`;
const building=(id,year,use,state)=>`<gml:featureMember><bu-ext2d:Building gml:id="ES.SDGC.BU.${id}"><bu-core2d:conditionOfConstruction>${state}</bu-core2d:conditionOfConstruction><bu-core2d:dateOfConstruction><bu-core2d:DateOfEvent><bu-core2d:beginning>${year}</bu-core2d:beginning></bu-core2d:DateOfEvent></bu-core2d:dateOfConstruction><bu-ext2d:currentUse>${use}</bu-ext2d:currentUse></bu-ext2d:Building></gml:featureMember>`;

(async()=>{
  // The interface loads them as modules; from Node they need another extension.
  const dir=fs.mkdtempSync(path.join(os.tmpdir(),"buildings3d-"));let M;
  try{for(const f of["three.core","three.module","props3d","buildings3d"])fs.writeFileSync(path.join(dir,f+".mjs"),fs.readFileSync(path.join(__dirname,f+".js"),"utf8").replace(/(["']\.\/[\w.]+)\.js(["'])/g,"$1.mjs$2"));M=await import(url.pathToFileURL(path.join(dir,"buildings3d.mjs")))}
  finally{fs.rmSync(dir,{recursive:true,force:true})}

  const l=M.parseCadastre(part("0001AA_part1",2,[0,0,0,10,8,10,8,0,0,0])+part("0001AA_part2",0,[8,0,8,10,12,10,12,0,8,0])+part("0002BB_part1",4,[20,0,20,20,40,20,40,0,20,0],[25,5,35,5,35,15,25,15,25,5]),building("0001AA","1920-01-01T00:00:00","1_residential","functional")+building("0002BB","1--01-01T00:00:00","3_industrial","ruin"));
  check(l.length===2&&l[0].floors===2&&l[0].year===1920&&l[0].use==="1_residential"&&!l[0].ruin,"cadastre: floors, year and use; parts below ground are left out");
  check(l[1].rings.length===2&&l[1].rings[1].length===4&&l[1].year===null&&l[1].ruin,"cadastre: courtyards, unknown year and ruins");
  check(M.parseCadastre("<ExceptionReport><Exception/></ExceptionReport>","").length===0,"cadastre: an error has no buildings");

  const madrid=M.toUtm(40.4168,-3.7038),soria=M.toUtm(41,-3);
  check(near(soria[0],500000,.001)&&near(soria[1],4538729,40)&&near(madrid[0],440290,40)&&near(madrid[1],4474254,40),"projection to UTM zone 30");
  const c=[[1000,2000],[1900,2010],[990,1100]],put=M.fromUtm(c,900),p=put(...c[1]),q=put(...c[2]);check(near(p[0],900,1e-6)&&near(p[1],0,1e-6)&&near(q[0],0,1e-6)&&near(q[1],900,1e-6),"from UTM to local metres");

  check(M.styleOf({use:"3_industrial",floors:1,area:900})===3&&M.styleOf({use:"1_residential",year:1900,floors:2,area:90})===0&&M.styleOf({use:"1_residential",year:1970,floors:6,area:300})===1&&M.styleOf({use:"1_residential",year:2005,floors:6,area:300})===2,"style from use and year");

  const box=(x,z,w,d,h,more)=>({rings:[[[x,z],[x+w,z],[x+w,z+d],[x,z+d]]],floor:0,foot:-1,height:h,year:1970,use:"1_residential",roof:[150,150,150],...more});
  const build=l=>M.buildingGeometry(M.prepareBuildings(l)),area=(g,f)=>{const P=g.attributes.position,I=g.index.array;let s=0;for(let i=0;i<I.length;i+=3){const[a,b,c]=[0,1,2].map(k=>[P.getX(I[i+k]),P.getY(I[i+k]),P.getZ(I[i+k])]),u=b.map((v,k)=>v-a[k]),w=c.map((v,k)=>v-a[k]),n=[u[1]*w[2]-u[2]*w[1],u[2]*w[0]-u[0]*w[2],u[0]*w[1]-u[1]*w[0]];s+=f(n,a)/2}return s};
  const size=n=>Math.hypot(...n);
  let[w,r]=build([box(0,0,20,30,12)]);check(near(area(w,size),100*13,.5)&&near(area(r,n=>n[1]),600,.5),"flat roof: walls and roof have the right area and the roof faces up");
  // Divergence: the walls face outwards if the volume they enclose is positive.
  check(area(w,(n,a)=>n[0]*a[0]+n[2]*a[2])>0,"walls face outwards");
  [w]=build([box(0,0,20,30,12),box(20,0,20,30,12)]);check(near(area(w,size),140*13+60*.4,.5),"no walls between two equal buildings");
  [w]=build([box(0,0,20,30,12),box(20,0,20,30,12,{ghost:true})]);check(near(area(w,size),70*13+30*.4,.5),"a building of the next tile hides a wall but is not drawn");
  [w]=build([box(0,0,20,30,24),box(20,0,20,30,12)]);{const F=w.attributes.facade,P=w.attributes.position;let blank=true;for(let i=0;i<F.count;i++)if(P.getX(i)===20&&P.getY(i)>12.1&&w.attributes.normal.getX(i)>.9&&F.getW(i)!==0)blank=false;check(blank,"party walls have no windows")}
  [w,r]=build([box(0,0,8,12,6,{year:1900,roof:[180,110,80]})]);{const P=r.attributes.position;let top=0;for(let i=0;i<P.count;i++)if(P.getY(i)>top)top=P.getY(i);check(top>6.8&&top<10,"tiled houses get a pitched roof");check(area(r,n=>n[1])>96,"with eaves")}
  const yard=box(0,0,40,40,12);yard.rings.push([[10,10],[30,10],[30,30],[10,30]]);[w,r]=build([yard]);check(near(area(w,size),240*13,.5)&&near(area(r,n=>n[1]),1200,.5),"courtyards");
  const L={...box(0,0,1,1,6,{year:1900,roof:[180,110,80]}),rings:[[[0,0],[20,0],[20,8],[8,8],[8,20],[0,20]]]};[w,r]=build([L]);check([w,r].every(g=>["position","normal","color"].every(n=>g.attributes[n].array.every(Number.isFinite))),"L-shaped house without invalid numbers");
  process.exit(failures?1:0)})();
