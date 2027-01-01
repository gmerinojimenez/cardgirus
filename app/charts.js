"use strict";
// Shared helpers, zones, TSS and SVG charts.
const $=s=>document.querySelector(s),$$=s=>[...document.querySelectorAll(s)];
const esc=s=>String(s??"").replace(/[&<>"']/g,c=>"&#"+c.charCodeAt(0)+";");
const num=(v,d=0)=>(Math.round(Number(v||0)*10**d)/10**d||0).toLocaleString(LOCALE,{minimumFractionDigits:d,maximumFractionDigits:d});
const mmss=s=>{s=Math.max(0,Math.round(s));const h=Math.floor(s/3600),m=Math.floor(s/60)%60,x=String(s%60).padStart(2,"0");return h?h+":"+String(m).padStart(2,"0")+":"+x:m+":"+x};
const clamp=(v,a,b)=>Math.max(a,Math.min(b,v));
const REDUCED_MOTION=matchMedia("(prefers-reduced-motion: reduce)").matches;

/* ---------- zones and load ---------- */
const POWER_ZONES=[[55,tx("zone.recovery")],[75,tx("zone.endurance")],[90,tx("zone.tempo")],[105,tx("zone.threshold")],[120,tx("zone.vo2")],[150,tx("zone.anaerobic")],[1e9,tx("zone.explosive")]];
const HR_ZONES=[[60,tx("zone.veryEasy")],[70,tx("zone.endurance")],[80,tx("zone.tempo")],[90,tx("zone.threshold")],[1e9,tx("zone.max")]];
const powerZone=pc=>POWER_ZONES.findIndex(z=>pc<=z[0]),hrZone=pc=>HR_ZONES.findIndex(z=>pc<=z[0]);
const powerZoneColor=i=>`var(--z${i+1})`,hrZoneColor=i=>`var(--z${[1,2,3,5,6][i]})`;
// Gradient: neutral on the level, blue downhill and yellow to dark red uphill.
const gradeColor=p=>p<-1?"#4f8fc9":p<3?"#7b8794":p<6?"#e0b040":p<9?"#ee8a30":p<12?"#dd4f33":"#a8233f";
const GRADES=[[tx("grade.descent"),-3],["0–3 %",1],["3–6 %",4],["6–9 %",7],["9–12 %",10],[tx("grade.over12"),15]];
const rateLoad=t=>t<50?[tx("load.easy"),tx("load.easyText")]:t<100?[tx("load.moderate"),tx("load.moderateText")]:t<150?[tx("load.hard"),tx("load.hardText")]:t<300?[tx("load.veryHard"),tx("load.veryHardText")]:[tx("load.extreme"),tx("load.extremeText")];
const ifLabel=f=>f<.75?tx("if.recovery"):f<.85?tx("if.endurance"):f<.95?tx("if.tempo"):f<1.05?tx("if.threshold"):tx("if.high");
// Advance estimate: normalized power (30 s moving mean raised to the fourth).
function estimate(tr){const q=[];let s=0,n4=0,n=0,t=0,tot=0;for(const x of tr){const d=Math.round(x.seconds);for(let i=0;i<d;i++){const w=x.startPct+(x.endPct-x.startPct)*i/d;q.push(w);s+=w;tot+=w;t++;if(t>30)s-=q[t-31];if(t>=30){n4+=(s/30)**4;n++}}}
  const np=n?(n4/n)**.25:t?tot/t:0,f=np/100;return{seconds:t,intFactor:f,tss:t/36*f*f,average:t?tot/t:0}}

/* ---------- route profiles ---------- */
const altEn=(p,km)=>{if(km<=p[0].km)return p[0].alt;let a=0,b=p.length-1;if(km>=p[b].km)return p[b].alt;while(b-a>1){const m=a+b>>1;p[m].km<=km?a=m:b=m}return p[a].alt+(p[b].alt-p[a].alt)*(km-p[a].km)/(p[b].km-p[a].km)};
const gradeAt=(p,km,r=.05)=>{const a=Math.max(p[0].km,km-r),b=Math.min(p.at(-1).km,km+r);return b>a?(altEn(p,b)-altEn(p,a))/((b-a)*10):0};
function routeStats(p){let sub=0,mx=0;const L=p.at(-1).km-p[0].km;for(let i=1;i<p.length;i++)sub+=Math.max(0,p[i].alt-p[i-1].alt);for(let k=p[0].km;k<p.at(-1).km;k+=.1)mx=Math.max(mx,gradeAt(p,k+.05));return{km:L,sub,mx,summit:Math.max(...p.map(q=>q.alt))}}
const simplify=(p,n)=>{if(p.length<=n)return p;const r=[];for(let i=0;i<n;i++)r.push(p[Math.round(i*(p.length-1)/(n-1))]);return r};
function routeArt(p){const q=simplify(p,120),x0=q[0].km,L=q.at(-1).km-x0,mi=Math.min(...q.map(a=>a.alt)),ma=Math.max(...q.map(a=>a.alt),mi+120),X=k=>(k-x0)/L*300,Y=a=>86-(a-mi)/(ma-mi)*74;let s="";
  for(let i=1;i<q.length;i++){const a=q[i-1],b=q[i],g=(b.alt-a.alt)/((b.km-a.km)*10);s+=`<path fill="${gradeColor(g)}" stroke="${gradeColor(g)}" stroke-width=".6" d="M${X(a.km).toFixed(1)} 92V${Y(a.alt).toFixed(1)}L${X(b.km).toFixed(1)} ${Y(b.alt).toFixed(1)}V92Z"/>`}
  return `<svg viewBox="0 0 300 92" preserveAspectRatio="none" aria-hidden="true">${s}</svg>`}
function planArt(e){const tot=e.blocks.reduce((s,t)=>s+t.seconds,0),isHr=e.type==="heartRate",m=isHr?100:Math.max(125,...e.blocks.map(t=>Math.max(t.startPct,t.endPct)));let x=0;
  return `<svg viewBox="0 0 300 96" preserveAspectRatio="none" aria-hidden="true">${e.blocks.map(t=>{const w=t.seconds/tot*300,a=x;x+=w;const g=Math.min(1.5,w/4),y=v=>96-(isHr?(v-40)/60:v/m)*92,c=isHr?hrZoneColor(hrZone((t.startPct+t.endPct)/2)):powerZoneColor(powerZone((t.startPct+t.endPct)/2));return `<path fill="${c}" d="M${a} 96V${y(isHr?t.endPct:t.startPct)}L${a+w-g} ${y(t.endPct)}V96Z"/>`}).join("")}</svg>`}
function mapSvg(p,id){const q=simplify(p.filter(a=>a.la!=null&&a.lo!=null),500);if(q.length<2)return"";const k=Math.cos(q[0].la*Math.PI/180),xs=q.map(a=>a.lo*k),ys=q.map(a=>-a.la),x0=Math.min(...xs),y0=Math.min(...ys),e=Math.max((Math.max(...xs)-x0)/280,(Math.max(...ys)-y0)/180)||1e-9,ox=(300-(Math.max(...xs)-x0)/e)/2,oy=(200-(Math.max(...ys)-y0)/e)/2;
  const P=q.map((a,i)=>[(xs[i]-x0)/e+ox,(ys[i]-y0)/e+oy,a.km]);let s="";for(let i=1;i<P.length;i++)s+=`<path stroke="${gradeColor(gradeAt(p,(P[i-1][2]+P[i][2])/2))}" d="M${P[i-1][0].toFixed(1)} ${P[i-1][1].toFixed(1)}L${P[i][0].toFixed(1)} ${P[i][1].toFixed(1)}"/>`;
  const svg=`<svg viewBox="0 0 300 200" role="img" aria-label="${tx("chart.map")}"><path d="M${P.map(a=>a[0].toFixed(1)+" "+a[1].toFixed(1)).join("L")}" fill="none" stroke="var(--line)" stroke-width="8" stroke-linejoin="round"/><g fill="none" stroke-width="3.5" stroke-linecap="round">${s}</g><circle cx="${P[0][0]}" cy="${P[0][1]}" r="5" fill="var(--good)"/><circle cx="${P.at(-1)[0]}" cy="${P.at(-1)[1]}" r="5" fill="var(--ink)"/>${id?`<circle id="${id}" r="7" fill="var(--ac)" stroke="var(--sup)" stroke-width="2.5"/>`:""}</svg>`;
  return{svg,en:km=>{let i=1;while(i<P.length-1&&P[i][2]<km)i++;const a=P[i-1],b=P[i],f=clamp((km-a[2])/((b[2]-a[2])||1),0,1);return[a[0]+(b[0]-a[0])*f,a[1]+(b[1]-a[1])*f]}}}

/* ---------- general chart: a single axis ---------- */
const nearest=(a,k,v)=>{let l=0,h=a.length-1;while(l<h){const m=l+h>>1;a[m][k]<v?l=m+1:h=m}return a[l]};
const smooth=(a,k,n)=>{const q=[];let s=0;return a.map(m=>{q.push(m[k]);s+=m[k];if(q.length>n)s-=q.shift();return s/q.length})};
const thin=a=>{const n=Math.ceil(a.length/1400);return n<2?a:a.filter((_,i)=>i%n===0)};
function niceStep(r,n){const p=10**Math.floor(Math.log10(r/n)),q=r/n/p;return p*(q>5?10:q>2?5:q>1?2:1)}
function drawChart(el,o){
  const W=Math.max(280,el.clientWidth-(parseFloat(getComputedStyle(el).paddingLeft)||0)*2),H=o.height||220,L=46,R=12,B=22,A=o.marks?.length?30:10,X=v=>L+(v-o.x0)/((o.x1-o.x0)||1)*(W-L-R),Y=v=>H-B-(clamp(v,o.y0,o.y1)-o.y0)/((o.y1-o.y0)||1)*(H-A-B);let s="";
  const py=niceStep(o.y1-o.y0,4);for(let v=Math.ceil(o.y0/py)*py;v<=o.y1;v+=py)s+=`<line x1="${L}" x2="${W-R}" y1="${Y(v)}" y2="${Y(v)}" stroke="var(--line)"/><text x="${L-8}" y="${Y(v)+4}" text-anchor="end">${num(v)}</text>`;
  const r=o.x1-o.x0,px=o.time?[30,60,120,300,600,900,1200,1800,3600].find(p=>r/p<=8)||7200:o.px||niceStep(r,7);
  for(let v=Math.ceil(o.x0/px)*px;v<=o.x1+1e-9;v+=px)s+=`<text x="${X(v)}" y="${H-5}" text-anchor="middle">${o.fx(v)}</text>`;
  const via=a=>a.map((p,i)=>(i&&!p.gap?"L":"M")+X(p.x).toFixed(1)+" "+Y(p.y).toFixed(1)).join("");
  for(const b of o.bands||[]){const g=Math.min(1.5,(X(b.b)-X(b.a))/4);s+=`<path fill="${b.c}" opacity="${o.cursor!=null&&b.b<=o.cursor?.9:.5}" d="M${X(b.a)} ${Y(b.y0)}V${Y(b.y1)}L${X(b.b)-g} ${Y(b.y2)}V${Y(b.y0)}Z"/>`}
  if(o.points){const q=simplify(o.points,260);for(let i=1;i<q.length;i++){const a=q[i-1],b=q[i],c=gradeColor((b.alt-a.alt)/((b.km-a.km)*10));s+=`<path fill="${c}" stroke="${c}" stroke-width=".7" opacity="${o.startKm!=null&&b.km<=o.startKm?.2:o.cursor!=null&&b.km>o.cursor?.55:1}" d="M${X(a.km).toFixed(1)} ${H-B}V${Y(a.alt).toFixed(1)}L${X(b.km).toFixed(1)} ${Y(b.alt).toFixed(1)}V${H-B}Z"/>`}}
  for(const b of o.bars||[]){const w=Math.min(44,(W-L-R)/o.bars.length-6),h=Y(o.y0)-Y(b.y),k=Math.min(4,h);if(h>0)s+=`<path fill="${b.c}" d="M${X(b.x)-w/2} ${H-B}v${-(h-k)}q0 ${-k} ${k} ${-k}h${w-2*k}q${k} 0 ${k} ${k}v${h-k}Z"/>`}
  for(const l of o.lines||[])if(l.p.length)s+=`<path fill="none" stroke="${l.c}" stroke-width="2.2" stroke-linejoin="round" ${o.animated&&!REDUCED_MOTION?'pathLength="1" stroke-dasharray="1" stroke-dashoffset="1"':""} d="${via(l.p)}">${o.animated&&!REDUCED_MOTION?'<animate attributeName="stroke-dashoffset" to="0" dur="1.1s" fill="freeze" calcMode="spline" keySplines=".2 .8 .2 1" keyTimes="0;1"/>':""}</path>`;
  s+=`<line x1="${L}" x2="${W-R}" y1="${H-B}" y2="${H-B}" stroke="var(--eje)"/>`;
  let free=0;for(const m of o.marks||[]){const x=X(m.x),w=m.t.length*7.5+30,l=clamp(x-w/2,L,W-R-w);s+=`<line x1="${x}" x2="${x}" y1="22" y2="${H-B}" stroke="var(--ink)" stroke-dasharray="2 3"/>`;if(l<free)continue;free=l+w+2;s+=`<rect x="${l}" y="2" width="${w}" height="20" rx="6" fill="var(--sup2)" stroke="var(--line)"/><path d="M${l+8} 17l5-9 5 9z" fill="var(--ac)"/><text x="${l+23}" y="16" style="fill:var(--ink)">${m.t}</text>`}
  if(o.cursor!=null)s+=`<line x1="${X(o.cursor)}" x2="${X(o.cursor)}" y1="${A}" y2="${H-B}" stroke="var(--ink)" stroke-width="2"/>`+(o.cursorY!=null?`<circle cx="${X(o.cursor)}" cy="${Y(o.cursorY)}" r="7" fill="var(--ac)" stroke="var(--sup)" stroke-width="2"/>`:"");
  s+=`<line class="cz" y1="${A}" y2="${H-B}" stroke="var(--ink2)" stroke-dasharray="3 3" visibility="hidden"/>`;
  let cardBody=el.querySelector(".plot");if(!cardBody){el.classList.add("chart");el.innerHTML='<h3></h3><div class="plot"></div><div class="tip" hidden></div>';cardBody=el.querySelector(".plot")}
  el.querySelector("h3").textContent=o.title||"";el.querySelector("h3").hidden=!o.title;cardBody.innerHTML=`<svg viewBox="0 0 ${W} ${H}" height="${H}" role="img" aria-label="${esc(o.title||o.name)}">${s}</svg>`;
  const pi=el.querySelector(".tip"),cz=()=>cardBody.querySelector(".cz"),hideTip=()=>{el._cx=null;pi.hidden=true;cz().setAttribute("visibility","hidden")};
  const move=cx=>{const c=cardBody.getBoundingClientRect(),v=o.x0+((cx-c.left)*W/c.width-L)/(W-L-R)*(o.x1-o.x0),t=v>=o.x0&&v<=o.x1?o.tip(v):null;if(!t)return hideTip();el._cx=cx;const z=cz();z.setAttribute("x1",X(v));z.setAttribute("x2",X(v));z.setAttribute("visibility","visible");pi.hidden=false;pi.textContent=t;pi.style.top="6px";pi.style.left=clamp(cx-el.getBoundingClientRect().left+12,8,el.clientWidth-pi.offsetWidth-8)+"px"};
  if(o.startKm>o.x0)cardBody.querySelector(".cz").insertAdjacentHTML("beforebegin",`<line x1="${X(o.startKm)}" x2="${X(o.startKm)}" y1="${A}" y2="${H-B}" stroke="var(--ac)" stroke-width="2.5"/>`);
  if(o.onPick){cardBody.style.cursor="pointer";cardBody.onclick=e=>{const c=cardBody.getBoundingClientRect();o.onPick(clamp(o.x0+((e.clientX-c.left)*W/c.width-L)/(W-L-R)*(o.x1-o.x0),o.x0,o.x1))}}
  el.onpointermove=e=>move(e.clientX);el.onpointerleave=hideTip;if(el._cx!=null)move(el._cx)}
function routeChart(el,p,extra){const a=p.map(q=>q.alt),mi=Math.min(...a),ma=Math.max(...a);drawChart(el,{name:tx("chart.routeProfile"),x0:p[0].km,x1:p.at(-1).km,y0:Math.floor((mi-15)/10)*10,y1:Math.max(ma,mi+90)*1.03,fx:v=>num(v,v%1?1:0),points:p,tip:v=>`km ${num(v,1)} · ${num(altEn(p,v))} m · ${num(gradeAt(p,v),1)} %`,...extra})}
const gradeLegend=()=>`<div class="legend">${GRADES.map(q=>`<span><i style="background:${gradeColor(q[1])}"></i>${q[0]}</span>`).join("")}</div>`;
