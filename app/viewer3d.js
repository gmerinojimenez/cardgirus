"use strict";
// 3D view of a route: the world (world3d.js, loaded only when needed), the HUD on top and the controls.
// Two uses: a preview from the route dialog, ridden by a simple simulation, and the live ride with the data of the bike.
const Viewer3D=(()=>{
  const SPEEDS=[1,4,15],icon=d=>`<svg class="ic" viewBox="0 0 24 24" aria-hidden="true"><path d="${d}"/></svg>`;
  let root=null,world=null,run=0,raf=0,last=0,hudAt=0,e=null,live=false,sim=null,S={},q={};
  const canShow=w=>w?.type==="route"&&w.points.filter(p=>p.la!=null&&p.lo!=null).length>1;

  function build(){root=el("div","v3",`<canvas class="v3World"></canvas><div class="v3Shade"></div>
    <div class="v3Top"><div class="v3Title"><h2>${esc(e.name)}</h2><p id="v3Where"></p>${live?"":`<p class="v3Note">${tx("v3.preview",num(sim.watts))}</p>`}</div><div class="v3Climb climbBar" id="v3K" hidden></div></div>
    <div class="v3Data"><div class="v3Main"><span class="zone" id="v3Z"></span><b class="num" id="v3W">0</b><small>W</small></div>
      <div><b class="num" id="v3P">–</b><small><svg class="heart" viewBox="0 0 24 24"><path d="M12 21S3 15 3 8.500A4.800 4.800 0 0112 6a4.800 4.800 0 019 2.500C21 15 12 21 12 21z"/></svg>${tx("bpm")}</small></div>
      <div><b class="num" id="v3R">0</b><small>rpm</small></div><div><b class="num" id="v3T">0:00</b><small>${tx("time")}</small></div></div>
    <div class="v3Radar"><div class="v3Dial"><canvas id="v3M" width="440" height="440"></canvas><i></i><em id="v3N">N</em></div>
      <div class="v3Bars"><span title="${tx("heartRate")}"><i id="v3bP"></i></span><span title="${tx("watts")}"><i id="v3bW"></i></span></div></div>
    <div class="v3Speed"><div><b class="num" id="v3V">0</b><small>km/h</small></div><p><span id="v3G"></span><span id="v3C"></span></p></div>
    <div class="v3Profile" id="v3L">${routeArt(e.points)}<i id="v3X"></i></div>
    <div class="v3Buttons">${live?`<button class="b min" data-a="pause"></button>`:`<button class="b min" data-a="play"></button>${SPEEDS.map(s=>`<button class="b min" data-s="${s}">×${s}</button>`).join("")}`}
      <button class="b min" data-a="camera" title="C">${icon("M3 7h4l2-3h6l2 3h4v13H3zM12 17a4 4 0 100-8 4 4 0 000 8z")}<span id="v3Cam"></span></button>
      <button class="b min" data-a="full">${tx("live.fullScreen")}</button>${live?`<button class="b min bad" data-a="finish">${tx("live.finish")}</button>`:""}<button class="b min" data-a="close">${tx(live?"v3.exit":"close")}</button></div>
    <p class="v3Credit" id="v3Cr"></p>
    <div class="v3Loading" id="v3Load" role="status"><div><h2>${esc(e.name)}</h2><p>${tx("v3.loading")}</p><s><i></i></s><p class="small">${tx("v3.sources")}</p><button class="b min" data-a="close">${tx("cancel")}</button></div></div>`);
    root.tabIndex=-1;root.setAttribute("role","dialog");root.setAttribute("aria-label",tx("v3.open")+" · "+e.name);document.body.append(root);root.focus({preventScroll:true});
    q={};for(const n of root.querySelectorAll("[id]"))q[n.id]=n;
    root.onclick=x=>{const b=x.target.closest("button");if(!b)return;b.blur();root.focus({preventScroll:true});action(b.dataset.a,+b.dataset.s)};
    if(!live){q.v3L.classList.add("pick");q.v3L.title=tx("v3.jump");q.v3L.onclick=x=>{const r=q.v3L.getBoundingClientRect(),a=e.points[0].km;sim.km=a+clamp((x.clientX-r.left)/r.width,0,.999)*(e.points.at(-1).km-a)}}
    labels()}
  function labels(){if(!root)return;const p=root.querySelector("[data-a=play]"),v=root.querySelector("[data-a=pause]");if(p)p.textContent=tx(sim.playing?"live.pause":"v3.play");if(v)v.textContent=tx(S.paused?"live.resume":"live.pause");
    root.querySelectorAll("[data-s]").forEach(b=>b.setAttribute("aria-pressed",+b.dataset.s===sim.times));q.v3Cam.textContent=tx("v3.cam."+(world?.camera||"chase"))}
  function action(a,s){if(s){sim.times=s;sim.playing=true}else if(a==="play")sim.playing=!sim.playing;else if(a==="pause")command("pause");else if(a==="finish"){if(confirm(tx("live.confirmFinish")))command("finish")}
    else if(a==="camera"&&world)world.camera=world.cameras[(world.cameras.indexOf(world.camera)+1)%world.cameras.length];
    else if(a==="full")document.fullscreenElement?document.exitFullscreen():document.documentElement.requestFullscreen().catch(()=>{});else if(a==="close"){if(live)localStorage.view3d="off";close()}labels()}
  addEventListener("keydown",x=>{if(!root||x.ctrlKey||x.metaKey||x.altKey)return;if(x.key==="Escape"&&!document.fullscreenElement)action("close");else if(x.key==="c"||x.key==="C")action("camera");else if(x.key===" "&&!live&&x.target.tagName!=="BUTTON"){x.preventDefault();action("play")}});

  // Preview: the same forces as the engine, at a steady power.
  function simulate(dt){const p=e.points,end=p.at(-1).km,t=sim.playing?dt*sim.times:0;let left=t;
    while(left>0&&sim.km<end){const h=Math.min(.1,left),g=gradeAt(p,sim.km),a=Math.atan(g/100),m=profile.weight+profile.bikeWeight,v=Math.max(1,sim.v),coast=g<-3.5&&sim.v>11;
      sim.w+=((coast?0:sim.watts)-sim.w)*Math.min(1,h*1.5);sim.v=clamp(sim.v+(sim.w*.97/v-m*9.81*(Math.sin(a)+.005*Math.cos(a))-.192*v*v)/m*h,1,18);sim.km=Math.min(end,sim.km+sim.v*h/1000);sim.t+=h;sim.rpm+=((coast?0:clamp(92-g*2.2,62,95))-sim.rpm)*Math.min(1,h*1.5);left-=h}
    if(sim.km>=end&&sim.playing){sim.playing=false;labels()}
    return{km:sim.km,speed:sim.playing?sim.v*3.6:0,rpm:sim.playing?sim.rpm:0,power:sim.playing?sim.w:0,gradient:gradeAt(p,sim.km),heartRate:null,seconds:sim.t}}

  function hud(){const p=e.points,a=p[0].km,end=p.at(-1).km,km=clamp(S.km,a,end),pc=S.power/profile.ftp*100,z=powerZone(pc),set=(n,t)=>{if(q[n].textContent!==t)q[n].textContent=t};
    set("v3W",num(S.power));set("v3Z","Z"+(z+1)+" "+POWER_ZONES[z][1]);q.v3Z.style.background=powerZoneColor(z);set("v3P",S.heartRate==null?"–":num(S.heartRate));set("v3R",num(S.rpm));set("v3T",mmss(S.seconds||0));set("v3V",num(S.speed));
    set("v3G",num(S.gradient,1)+" %");q.v3G.style.background=gradeColor(S.gradient);set("v3C",S.chainring?S.chainring+"×"+S.sprocket:"");
    set("v3Where",`${num(km-a,1)} / ${num(end-a,1)} km · ${num(altEn(p,km))} m · ${tx("live.toFinish")} ${num(end-km,1)} km`);q.v3X.style.left=100*(km-a)/(end-a)+"%";
    const h=S.heartRate==null?0:S.heartRate/profile.maxHeartRate*100;q.v3bP.style.width=clamp((h-40)/.6,0,100)+"%";q.v3bP.style.background=h?hrZoneColor(hrZone(h)):"none";q.v3bW.style.width=clamp(pc/1.5,0,100)+"%";q.v3bW.style.background=powerZoneColor(z);
    if(S.heartRate)document.documentElement.style.setProperty("--lat",60/S.heartRate+"s");
    if(live){const k=$("#vK");q.v3K.hidden=!k?.innerHTML;if(k&&q.v3K.innerHTML!==k.innerHTML)q.v3K.innerHTML=k.innerHTML}
    set("v3Cr",`${world.credit} · © OpenStreetMap, OpenFreeMap · Terrain Tiles (EU-DEM, SRTM)`);
    const r=world.radar(q.v3M.getContext("2d"),440,260),t=r-Math.PI,R=47;q.v3N.style.transform=`translate(-50%,-50%) translate(${Math.sin(t)*R*2.05}px,${-Math.cos(t)*R*2.05}px)`}
  function loop(now){raf=requestAnimationFrame(loop);const dt=Math.min(.25,(now-last)/1000||0);last=now;if(!live)S=simulate(dt);world.setState({km:S.km,speed:S.speed,rpm:S.rpm,grade:S.gradient,live});world.step(dt);if(now-hudAt>90){hudAt=now;hud()}}

  async function open(workout,isLive){close();e=workout;live=!!isLive;S=live?state:{};const mine=++run;sim={km:e.points[0].km,v:5,w:0,rpm:0,t:0,times:1,playing:true,watts:profile.ftp*.75};if(live){localStorage.view3d="on";Scene.stop()}build();
    const first=live?state.km:sim.km;let w=null;
    try{const m=await import("/world3d.js");if(mine!==run)return;
      w=await m.createWorld(root.querySelector(".v3World"),{points:e.points,km:first,labels:{start:tx("live.startSign"),finish:tx("live.finishSign")},closed:()=>mine!==run,onProgress:f=>{if(mine===run)q.v3Load.querySelector("i").style.width=f*100+"%"}})}
    catch(x){if(mine!==run)return;console.error(x);if(live)localStorage.view3d="off";close();notify(tx("v3.failed"));return}
    if(mine!==run){w.close();return}world=w;q.v3Load.classList.add("done");setTimeout(()=>{if(mine===run)q.v3Load.hidden=true},700);labels();last=performance.now();raf=requestAnimationFrame(loop)}
  function close(){if(!root)return;run++;cancelAnimationFrame(raf);world?.close();world=null;root.remove();root=null;if(live&&view==="live"&&!state.finished){const c=$("#live .scene canvas");if(c)Scene.start(c)}}
  return{open,close,canShow,get isOpen(){return!!root},get world(){return world},get sim(){return sim},
    update(s){if(!root||!live)return;S=s;if(s.paused)S={...s,speed:0,rpm:0};labels()}}})();
