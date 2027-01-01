"use strict";
// Tests for climbs.js, the only part of the interface with its own. Optional, needs Node: node app/climbs.test.js
const fs=require("fs"),vm=require("vm"),path=require("path"),read=f=>fs.readFileSync(path.join(__dirname,f),"utf8").replace(/^\uFEFF/,"");
const box={tx:(k,...a)=>k+a.join(),LOCALE:"en-GB",matchMedia:()=>({matches:true}),document:{}};
const T=vm.runInNewContext(read("charts.js")+read("climbs.js").replace('"use strict";',"")+";({altEn,findClimbs,komPoints,timeAt,komTable,compareAt,gapText})",box);
const routes=Object.fromEntries(JSON.parse(read("routes.json")).map(r=>[r.id,r.points]));
let failures=0;const check=(ok,t)=>{console.log((ok?"ok   ":"FAIL ")+t);if(!ok)failures++};
// A ride at constant speed (m/s), sampled like the engine: once per second and rounded to 0.1.
const ride=(id,p,v,startKm=0)=>{const L=p.at(-1).km*1000,samples=[];for(let t=1;t*v<=L;t++)samples.push({t,d:+(t*v).toFixed(1),v:+(v*3.6).toFixed(1),a:+T.altEn(p,t*v/1000).toFixed(1)});return{id,startedAt:id,startKm,samples}};
const from=(p,km)=>p.filter(q=>q.km>=km).map(q=>({...q,km:+(q.km-km).toFixed(4)})),near=(a,b,e=1)=>Math.abs(a-b)<=e;
const names=id=>T.findClimbs(routes[id]).map(c=>c.name).filter(Boolean).join();

check(names("bustarviejo")==="Puerto de la Morcuera,Puerto de Canencia"&&names("sanremo")==="Cipressa,Poggio","climbs of the routes with several passes");
check(["alpe","angliru","covadonga","ventoux","tourmalet","stelvio","navacerrada","calobra","morcuera"].every(id=>T.findClimbs(routes[id]).length===1&&names(id)),"one named climb on each pass");
check(T.findClimbs([{km:0,alt:10},{km:20,alt:12}]).length===0&&T.komPoints([{km:0,alt:10},{km:20,alt:12}]).length===1,"a flat route only has the finish");

const V=routes.ventoux,slow=ride("2026-01-01",V,4),fast=ride("2026-01-02",V,5),late=ride("2026-01-03",V,4.5);
let [c,f]=T.komTable(V,0,[late,slow,fast]);
check(c.efforts.length===3&&c.best.id==="2026-01-02"&&c.last.id==="2026-01-03"&&near(c.best.seconds,(c.b-c.a)*200),"KOM and last effort, with the summit on the finish line");
check(near(f.best.seconds,V.at(-1).km*200),"whole route timed up to the finish line");
const half=(c.a+c.b)/2,x=T.compareAt(c,half,(half-c.a)*1000/4.75);
check(x.place===2&&x.of===4&&x.best>0&&x.last<0&&near(x.best,(half-c.a)*1000*(1/4.75-1/5)),"comparison halfway up the climb");
check(T.komTable(V,0,[{...fast,samples:fast.samples.slice(0,3000)}])[0].efforts.length===0,"an unfinished climb does not count");
const easy=V.map(q=>({...q,alt:300+(q.alt-300)*.95}));
check(T.komTable(easy,0,[fast])[0].efforts.length===0&&T.komTable(routes.stelvio,0,[fast]).every(s=>!s.efforts.length),"another difficulty or another route does not count");
const B=routes.bustarviejo,part=from(B,40),canencia=l=>l.find(s=>s.name==="Puerto de Canencia");
check(canencia(T.komTable(B,0,[ride("a",part,5,40)])).efforts.length===1&&canencia(T.komTable(part,40,[ride("b",B,5)])).efforts.length===1,"rides from another starting point are compared");
check(T.komTable(B,0,[ride("a",part,5,40)])[1].efforts.length===0,"a climb before the starting point does not count");
check(T.compareAt(T.komTable(V,0,[])[0],half,10)===null&&T.timeAt([],50)===null&&T.timeAt([],0)===0,"without previous rides");
check(T.gapText(-12.4)==="−0:12"&&T.gapText(65)==="+1:05"&&T.gapText(.3)==="±0:00","gaps");
console.log(failures?failures+" FAILURES":"ALL PASSED");process.exit(failures?1:0);
