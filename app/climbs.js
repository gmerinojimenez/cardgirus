"use strict";
// Climbs of a route and personal KOMs, worked out from the saved sessions.

/* ---------- climbs ---------- */
// Names of known summits: [name, latitude, longitude]. Found by position, so they also work on GPX files and trimmed routes.
const SUMMITS=[["Alpe d'Huez",45.09242,6.07046],["L'Angliru",43.22518,-5.93864],["Lagos de Covadonga",43.27628,-4.99638],["Mont Ventoux",44.17331,5.27844],["Col du Tourmalet",42.90813,.14509],["Passo dello Stelvio",46.52877,10.4537],["Puerto de Navacerrada",40.78855,-4.00372],["Coll dels Reis",39.83025,2.81678],["Cipressa",43.85211,7.93218],["Poggio",43.82791,7.81637],["Puerto de la Morcuera",40.82823,-3.83193],["Puerto de Canencia",40.87037,-3.76619]];
const summitName=q=>q.la==null||q.lo==null?null:SUMMITS.find(s=>Math.hypot(s[1]-q.la,(s[2]-q.lo)*Math.cos(q.la*Math.PI/180))*111<.4)?.[0]??null;
// A climb is a stretch that gains height faster than a 2 % slope. It ends when it loses too much against that slope,
// so short flats or dips inside a mountain pass do not split it.
function findClimbs(p){const score=q=>q.alt-20*q.km,r=[];let a=p[0],b=p[0];
  const close=()=>{const km=b.km-a.km,gain=b.alt-a.alt;if(gain>=50&&km>=.5&&gain/km>=30)r.push({kind:"climb",a:a.km,b:b.km,gain,grade:gain/km/10,name:summitName(b)})};
  for(const q of p){if(score(q)>score(b))b=q;else if(score(q)<score(a)||score(b)-score(q)>Math.max(25,.2*(b.alt-a.alt))){close();a=b=q}}
  close();return r}
// Points with a KOM: the top of each climb and the finish line.
const komPoints=p=>[...findClimbs(p),{kind:"finish",a:p[0].km,b:p.at(-1).km,name:null}];

/* ---------- efforts ---------- */
// Seconds at which a ride reached a distance (m), or null. Samples are taken once per second, so the finish line
// is crossed up to one second after the last one.
function timeAt(m,d){if(d<=0)return 0;const z=m.at(-1);if(!z)return null;
  if(z.d<d){const s=(d-z.d)/(z.v/3.6);return s<=1.1?z.t+s:null}
  let l=0,h=m.length-1;while(l<h){const k=l+h>>1;m[k].d<d?l=k+1:h=k}
  const x=m[l],y=l?m[l-1]:{t:0,d:0};return y.t+(x.t-y.t)*(d-y.d)/((x.d-y.d)||1)}
function altitudeAt(m,d){let l=0,h=m.length-1;while(l<h){const k=l+h>>1;m[k].d<d?l=k+1:h=k}
  const x=m[l],y=m[l-1];return y&&x.d>d?y.a+(x.a-y.a)*(d-y.d)/((x.d-y.d)||1):x.a}
// The ride is valid if it covered the whole stretch over the same road: the elevation profile has to match. That leaves out
// other routes, edited ones and other climb difficulties without depending on names, and accepts sessions saved by early versions.
function effortOn(ride,p,startKm,s){const shift=(startKm-(ride.startKm||0))*1000,d0=s.a*1000+shift,d1=s.b*1000+shift,m=ride.samples;if(d0<-1||!m?.length)return null;
  const t0=timeAt(m,d0),t1=timeAt(m,d1);if(t0==null||t1==null)return null;
  for(let i=1;i<=40;i++){const km=s.a+(s.b-s.a)*i/40;if(Math.abs(altitudeAt(m,km*1000+shift)-altEn(p,km))>1.5)return null}
  return{id:ride.id,startedAt:ride.startedAt,seconds:t1-t0,at:km=>timeAt(m,km*1000+shift)-t0}}
// KOM points with their previous efforts, from oldest to newest.
function komTable(p,startKm,rides){return komPoints(p).map(s=>{const efforts=rides.map(r=>effortOn(r,p,startKm,s)).filter(Boolean).sort((x,y)=>x.startedAt<y.startedAt?-1:1);
  return{...s,efforts,best:efforts.reduce((m,e)=>!m||e.seconds<m.seconds?e:m,null),last:efforts.at(-1)||null}})}
// How the current ride is doing at a point of the stretch, in seconds. Negative: ahead.
function compareAt(s,km,seconds){if(!s.efforts.length)return null;const d=s.efforts.map(e=>seconds-e.at(km));
  return{best:seconds-s.best.at(km),last:d.at(-1),average:d.reduce((a,b)=>a+b,0)/d.length,place:1+d.filter(x=>x>0).length,of:d.length+1}}

/* ---------- saved rides ---------- */
// Each session is read once. Sequentially: the server shares a lock with the brake control.
const Rides=(()=>{const cache=new Map();let loading=null;
  const read=async()=>{const list=(await api("history")).filter(s=>s.type==="route"&&!(state.active&&!state.finished&&s.id===state.session)),ids=new Set(list.map(s=>s.id));
    for(const id of cache.keys())if(!ids.has(id))cache.delete(id);
    for(const s of list)if(!cache.has(s.id))try{const x=await api("session?id="+s.id);cache.set(s.id,{id:x.id,startedAt:x.startedAt,startKm:x.startKm||0,samples:x.samples||[]})}catch{}
    return[...cache.values()]};
  return{load:()=>loading||(loading=read().finally(()=>{loading=null}))}})();

/* ---------- texts ---------- */
const pointName=s=>s.name||(s.kind==="finish"?tx("kom.wholeRoute"):tx("kom.summitAt",num(s.b,1)));
const gapText=s=>{const r=Math.round(s);return(r<0?"−":r>0?"+":"±")+mmss(Math.abs(r))};
const gapColor=s=>Math.round(s)<0?"var(--good)":Math.round(s)>0?"var(--bad)":"var(--ink)";
const gapHtml=s=>`<span class="gap" style="color:${gapColor(s)}">${gapText(s)}</span>`;
// Flags for the charts: one per summit, or the finish on a route without climbs.
function komMarks(l){const c=l.filter(s=>s.kind==="climb");return(c.length?c:l).map(s=>({x:s.b,t:s.best?mmss(s.best.seconds):"–"}))}
