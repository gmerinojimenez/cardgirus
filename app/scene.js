"use strict";
// Animated scene: the cyclist rides the real profile at the speed and cadence of the bike.
const Scene=(()=>{
  let cv,g,raf=0,d=null,km=0,speed=0,rpm=0,grade=0,wheel=0,crank=0,last=0,col={};
  const css=n=>getComputedStyle(document.documentElement).getPropertyValue("--"+n).trim();
  const noise=x=>Math.sin(x*1.7)+Math.sin(x*3.1+1.3)*.5+Math.sin(x*7.3+4)*.22;
  const random=n=>{const x=Math.sin(n*127.1)*43758.5453;return x-Math.floor(x)};
  function refreshColors(){for(const n of ["sky1","sky2","hill1","hill2","soil","grass","ink","ink2","sup","ac"])col[n]=css(n)}
  const alt=k=>d.points?altEn(d.points,k):(k-km)*grade*10;

  function hill(W,H,base,height,f,des,c){g.fillStyle=c;g.beginPath();g.moveTo(0,H);for(let x=0;x<=W+8;x+=8)g.lineTo(x,base-(noise((x+des)*f)+1.7)*height);g.lineTo(W,H);g.fill()}
  function cyclist(x,y,ang,e){
    g.save();g.translate(x,y);g.rotate(ang);g.scale(e,e);g.lineCap=g.lineJoin="round";
    const R=17,axles=[[-27,-R],[27,-R]],bb=[-4,-15],saddle=[-13,-47],handlebar=[21,-50];
    for(const c of axles){g.strokeStyle=col.ink;g.lineWidth=2.6;g.beginPath();g.arc(c[0],c[1],R,0,7);g.stroke();g.lineWidth=.7;g.globalAlpha=.55;g.beginPath();for(let i=0;i<7;i++){const a=wheel+i*Math.PI/3.5;g.moveTo(c[0],c[1]);g.lineTo(c[0]+Math.cos(a)*R,c[1]+Math.sin(a)*R)}g.stroke();g.globalAlpha=1}
    const foot=a=>[bb[0]+Math.cos(a)*8.5,bb[1]+Math.sin(a)*8.5],standing=grade>8&&rpm>0,bal=standing?Math.sin(crank)*1.6:0;
    const hip=standing?[-6+bal,-58]:[-12,-51],shoulder=standing?[13+bal,-80]:[10,-75];
    const line=(p,c,w)=>{g.strokeStyle=c;g.lineWidth=w;g.beginPath();p.forEach((q,i)=>i?g.lineTo(q[0],q[1]):g.moveTo(q[0],q[1]));g.stroke()};
    const leg=(a,c)=>{const p=foot(a),dx=p[0]-hip[0],dy=p[1]-hip[1],D=Math.min(Math.hypot(dx,dy),45.5),A=23,b=Math.atan2(dy,dx)-Math.acos(clamp(D/(2*A),-1,1)),r=[hip[0]+Math.cos(b)*A,hip[1]+Math.sin(b)*A];line([hip,r],c,7);line([r,p],c==="#20252c"?"#b98362":"#8f6048",5);line([p,[p[0]+6,p[1]+1]],"#f2f4f6",4);line([bb,p],col.ink,2.4)};
    leg(crank+Math.PI,"#14181d");
    line([axles[0],bb,[18,-41],saddle,bb],col.ac,3.2);line([axles[0],[-12,-41]],col.ac,2.4);line([[18,-46],axles[1]],col.ac,3);line([[-18,-48],[-8,-48]],col.ink,3.6);line([[17,-46],[22,-49],[25,-45]],col.ink,2.6);
    g.strokeStyle=col.ink;g.lineWidth=1.6;g.beginPath();g.arc(bb[0],bb[1],5,0,7);g.stroke();
    leg(crank,"#20252c");
    line([hip,shoulder],col.ac,13);line([shoulder,[standing?22:20,-61],handlebar],"#b98362",4.6);line([shoulder,[shoulder[0]+5,shoulder[1]+8]],col.ac,7);
    g.fillStyle="#b98362";g.beginPath();g.arc(shoulder[0]+8,shoulder[1]-9,6.2,0,7);g.fill();g.fillStyle=col.ink;g.beginPath();g.ellipse(shoulder[0]+7,shoulder[1]-12.5,9,5.6,.18,Math.PI,0);g.fill();g.restore()}

  function render(dt){
    const W=cv.clientWidth,H=cv.clientHeight,k=devicePixelRatio||1;if(!W)return;if(cv.width!==Math.round(W*k)||cv.height!==Math.round(H*k)){cv.width=Math.round(W*k);cv.height=Math.round(H*k)}
    g.setTransform(k,0,0,k,0,0);
    speed+=(d.speed-speed)*Math.min(1,dt*3);rpm+=(d.rpm-rpm)*Math.min(1,dt*4);grade+=(d.grade-grade)*Math.min(1,dt*2);
    km+=speed/3600*dt;const dif=d.km-km;km=Math.abs(dif)>.08?d.km:km+dif*Math.min(1,dt*1.5);
    if(!REDUCED_MOTION){wheel+=speed/3.6*dt/.34;crank+=rpm/60*Math.PI*2*dt}
    const m=clamp(W/330,1.9,4),px=W*(W>900?.47:.4),vert=m*1.35,aC=alt(km),py=H*.8,X=q=>px+(q-km)*1000*m,Y=q=>py-(alt(q)-aC)*vert;
    const sky=g.createLinearGradient(0,0,0,H);sky.addColorStop(0,col.sky1);sky.addColorStop(1,col.sky2);g.fillStyle=sky;g.fillRect(0,0,W,H);
    const av=km*1000;hill(W,H,H*.52,H*.115,.0042,av*.12+400,col.hill1);hill(W,H,H*.66,H*.07,.0085,av*.4+90,col.hill2);
    const k0=km-px/m/1000-.02,k1=km+(W-px)/m/1000+.02;
    g.fillStyle=col.grass;g.beginPath();g.moveTo(0,H);for(let x=-10;x<=W+10;x+=10)g.lineTo(x,Y(km+(x-px)/m/1000)-7);g.lineTo(W+10,H);g.fill();
    const begin=d.points?d.points[0].km:-1e9,finish=d.points?d.points.at(-1).km:1e9;
    for(let i=Math.floor(k0/.017);i<=k1/.017;i++){const r=random(i);if(r<.45)continue;const q=(i+random(i+.5)*.7)*.017,x=X(q),y=Y(q)-5,t=16+r*24,snow=d.points&&alt(q)>2000;if(snow&&r<.86)continue;g.fillStyle=col.hill2;g.fillRect(x-1.5,y-6,3,8);g.fillStyle=r>.75?col.grass:col.hill1;g.globalAlpha=.96;g.beginPath();g.moveTo(x-t*.3,y-4);g.lineTo(x,y-t-6);g.lineTo(x+t*.3,y-4);g.fill();g.globalAlpha=1}
    // road coloured by steepness
    const step=.02;for(let q=Math.floor(k0/step)*step;q<k1;q+=step){const a=q,b=q+step,c=d.points?gradeColor(gradeAt(d.points,clamp(a+step/2,begin,finish),.04)):gradeColor(grade);g.fillStyle=c;g.beginPath();g.moveTo(X(a),Y(a));g.lineTo(X(b)+.8,Y(b));g.lineTo(X(b)+.8,Y(b)+9);g.lineTo(X(a),Y(a)+9);g.fill()}
    g.fillStyle=col.soil;g.beginPath();g.moveTo(0,H);for(let x=-10;x<=W+10;x+=10)g.lineTo(x,Y(km+(x-px)/m/1000)+9);g.lineTo(W+10,H);g.fill();
    g.textAlign="center";g.font="600 14px Bahnschrift,'Segoe UI',sans-serif";g.fillStyle=col.ink2;
    if(d.points)for(let q=Math.ceil(Math.max(k0,begin)/.05)*.05;q<Math.min(k1,finish);q+=.05)g.fillText(num(gradeAt(d.points,q,.04))+" %",X(q),Y(q)+30);
    for(let q=Math.ceil(k0);q<=k1;q++)if(q>0&&q<finish){const x=X(q),y=Y(q);g.fillStyle=col.ink;g.fillRect(x-1,y-34,2,34);g.fillStyle=col.sup;g.beginPath();g.roundRect(x-25,y-56,50,23,5);g.fill();g.fillStyle=col.ink;g.fillText("km "+q,x,y-39)}
    for(const [q,t] of d.points?[[begin,tx("live.startSign")],[finish,tx("live.finishSign")],...(d.marks||[]).filter(m=>finish-m.x>.1).map(m=>[m.x,"KOM "+m.t])]:[])if(q>=k0&&q<=k1){const x=X(q),y=Y(q);g.fillStyle=col.ink;g.fillRect(x-48,y-104,3,104);g.fillRect(x+45,y-104,3,104);g.fillStyle=col.ac;g.fillRect(x-52,y-126,104,26);g.fillStyle="#14161a";g.font="700 17px Bahnschrift,sans-serif";g.fillText(t,x,y-107);g.font="600 14px Bahnschrift,sans-serif"}
    const e=.012,ang=Math.atan2(Y(km+e)-Y(km-e),X(km+e)-X(km-e));g.fillStyle="rgba(0,0,0,.25)";g.beginPath();g.ellipse(px,py+3,46*clamp(H/215,1,1.75),4,ang,0,7);g.fill();cyclist(px,py,ang,clamp(H/215,1,1.75))}

  function cycle(t){const dt=Math.min(.1,(t-last)/1000);last=t;if(d&&cv.isConnected&&!document.hidden)render(dt);raf=requestAnimationFrame(cycle)}
  return{
    start(board){cv=board;g=cv.getContext("2d");refreshColors();d=null;speed=rpm=grade=0;cancelAnimationFrame(raf);last=performance.now();raf=requestAnimationFrame(cycle)},
    update(o){if(!d)km=o.km;d=o},stop(){cancelAnimationFrame(raf);d=null},refreshColors}
})();
