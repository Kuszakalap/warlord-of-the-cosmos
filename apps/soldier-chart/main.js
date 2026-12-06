// Soldier recognition chart (L5). Ported from the v1.1 artifact; data and art come from typed modules.
import * as U from '@/data/units';
import { rng } from '@/shared/rng';
import { mk, canvasPath, hex } from '@/shared/draw';
import { drawSoldier } from '@/render/art/soldierArt';
{
'use strict';
const PI=Math.PI,COL={player:0x3fe0b0,enemy:0xff6b57};
const S={view:'soldiers',seed:4242,fac:'player',glow:true,zoom:2};
const $=id=>document.getElementById(id);
const esc=s=>String(s).replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));


const EXT=34,CY=6;
function render(cv,u,col,extra){
  const d=devicePixelRatio||1,w=cv.clientWidth,h=cv.clientHeight;if(!w||!h)return;cv.width=Math.round(w*d);cv.height=Math.round(h*d);
  const g=cv.getContext('2d');g.setTransform(d,0,0,d,0,0);
  const sc=extra&&extra.scale?extra.scale:Math.min(w,h)/2/(extra&&extra.ext||EXT);
  g.save();g.translate(w/2,h/2+CY*sc);g.scale(sc,sc);drawSoldier(mk(canvasPath(g),col,1,1/Math.max(.6,sc)*(extra&&extra.scale?1.1:1)),u,undefined,true);g.restore();
  post(g,cv,d,extra&&extra.cellGrid?CELLPX*S.zoom*d:24*d);
}
function post(g,cv,d,step){const W=cv.width,H=cv.height;g.setTransform(1,0,0,1,0,0);
  if(S.glow){g.globalCompositeOperation='lighter';g.filter=`blur(${2.4*d}px)`;g.globalAlpha=.8;g.drawImage(cv,0,0);g.filter='none';g.globalAlpha=1}
  g.globalCompositeOperation='destination-over';g.strokeStyle='rgba(63,224,176,.07)';g.lineWidth=1;g.beginPath();
  for(let x=(W/2)%step;x<W;x+=step){g.moveTo(x,0);g.lineTo(x,H)}for(let y=(H/2)%step;y<H;y+=step){g.moveTo(0,y);g.lineTo(W,y)}g.stroke();
  g.fillStyle='#071217';g.fillRect(0,0,W,H);g.globalCompositeOperation='source-over'}

/* ---------- descriptions ---------- */
const DN=t=>U.DMG_INFO[t].n;
function handTxt(h){if(h.kind==='both')return'<i>(holding the two-handed weapon)</i>';if(h.kind==='tool')return esc(U.TOOLS[h.k].n);return`${esc(U.FORMS[h.k].n)} <em>${esc(DN(h.dmg))}</em>`}
function desc(u){const st=U.unitStats(u),A=U.ARMOUR[u.armour];
  return`<div><b>Body</b> ${esc(U.BODIES[u.body].n)}${U.BODIES[u.body].dr?` <i>(takes ${Math.round((1-U.BODIES[u.body].dr)*100)} % less damage)</i>`:''}</div>
  <div><b>Armour</b> ${esc(A.n)} <i>(stops ${esc(DN(U.strongVs(u.armour)))}, weak to ${esc(DN(U.weakVs(u.armour)))})</i></div>
  <div><b>R arm</b> ${handTxt(u.R)}</div><div><b>L arm</b> ${handTxt(u.L)}</div><div><b>Rear</b> ${esc(U.REAR[u.rear].n)}</div>
  <span class="st">HP ${st.hp} · speed ${st.speed} · ${st.bestDps} DPS at ${st.bestRange} cells</span>`}

/* ---------- views ---------- */
const out=$('out');let jobs=[];
const card=(i,html,real=true)=>`<div class="card"><canvas class="big" data-i="${i}" role="img" aria-label="Soldier"></canvas>${real?`<canvas class="real" data-r="${i}" role="img" aria-label="Same soldier at real HQ size"></canvas>`:''}<div class="d">${html}</div></div>`;
function bind(units,ext){jobs=[];out.querySelectorAll('canvas[data-i]').forEach(cv=>jobs.push(()=>render(cv,units[+cv.dataset.i],COL[S.fac],ext?{ext}:null)));
  out.querySelectorAll('canvas[data-r]').forEach(cv=>jobs.push(()=>render(cv,units[+cv.dataset.r],COL[S.fac],{scale:CELLPX/22})));run()}
function run(){for(const j of jobs)j()}
const CELLPX=24;
function soldiers(){const r=rng(S.seed),units=[];let html='';
  for(let i=0;i<18;i++){const u=U.genUnit(r);units.push(u);html+=card(i,desc(u))}
  out.innerHTML=`<section class="row"><h2>Generated soldiers</h2><p class="sub">Random loadouts from the shared piece pool. The small inset shows the same soldier at real HQ size (one map cell is 24 px at zoom 1). Two-handed weapons are held across the chest unless the body is a heavy suit. Armour is drawn bold, as in battle: its texture shows what it stops.</p><div class="cards">${html}</div></section>`;bind(units)}
const BASE={body:'light',armour:'composite',R:{kind:'form',k:'rifle',dmg:'kinetic'},L:{kind:'tool',k:'medkit'},rear:'none'};
const ABASE={...BASE,R:{kind:'form',k:'pistol',dmg:'kinetic'}};
function armourView(){const units=[];let html='';
  const order=['kinetic','laser','plasma','ion','explosive'];
  for(const set of['A','B']){for(const s of order){const a=Object.keys(U.ARMOUR).find(k=>U.ARMOUR[k].set===set&&U.strongVs(k)===s);const u={...ABASE,armour:a};units.push(u);
    html+=card(units.length-1,`<div><b>${esc(U.ARMOUR[a].n)}</b></div><div><i>Stops ${esc(DN(s))}</i>, weak to <em>${esc(DN(U.weakVs(a)))}</em></div><div>${set==='B'?'Light blue outline':'Grey outline'}</div>`)}}
  const rows=Object.keys(U.ARMOUR).map(a=>`<tr><td>${esc(U.ARMOUR[a].n)}</td>${U.ARMOUR[a].thru.map(v=>`<td class="${v===40?'s':v===120?'w':''}">${v}</td>`).join('')}</tr>`).join('');
  out.innerHTML=`<section class="row"><h2>Ten armours on the same soldier</h2><p class="sub">Shown on a light trooper with a pistol, drawn larger than elsewhere. Top row: grey variants. Bottom row: light blue variants. Columns go kinetic, laser, plasma, ion, explosive by what the armour stops. The outline texture shows what the armour stops; its colour shows which of the two variants it is. Armour colours stay the same on both sides, so side colours can change later.</p><div class="cards">${html}</div>
  <h2 style="margin-top:22px;font-size:19px">Damage let through (%)</h2><div class="scroll"><table class="mx"><thead><tr><th>Armour</th>${U.DMG.map(d=>`<th>${esc(DN(d))}</th>`).join('')}</tr></thead><tbody>${rows}</tbody></table></div><p class="sub">Every row and every column holds the same five values (40, 60, 80, 100, 120). Green: stops it hard. Red: weak to it.</p></section>`;bind(units,20)}
function partsView(){const units=[];let html='';const add=(u,t)=>{units.push(u);return card(units.length-1,t)};
  const sec=(h,sub,items)=>`<section class="row"><h2>${h}</h2><p class="sub">${sub}</p><div class="cards">${items}</div></section>`;
  let a='';for(const b in U.BODIES){const B=U.BODIES[b];a+=add({...BASE,body:b},`<b>${esc(B.n)}</b><div>HP ${B.hp} · speed ${B.speed} · sight ${B.sight}${B.dr?` · takes ${Math.round((1-B.dr)*100)} % less damage`:''}${B.toolSpeed?` · tools ${B.toolSpeed}× faster`:''}</div><div>${esc(B.note)}</div>`)}
  let f='';for(const k in U.FORMS){const F=U.FORMS[k],two=F.hands===2;const u={...BASE,R:{kind:'form',k,dmg:'kinetic'},L:two?{kind:'both'}:{kind:'tool',k:'medkit'}};
    f+=add(u,`<b>${esc(F.n)}</b>${two?' <i>(two-handed)</i>':''}<div>${U.dps(k,'kinetic',null).toFixed(1)} DPS · range ${F.opt}${F.max>F.opt?'–'+F.max:''} cells</div><div>${esc(F.note)}</div>`)}
  let dm='';for(const t of U.DMG){dm+=add({...BASE,R:{kind:'form',k:'rifle',dmg:t}},`<b>${esc(DN(t))}</b><div>${esc(U.DMG_INFO[t].fx)}</div>`)}
  let tl='';for(const k in U.TOOLS){tl+=add({...BASE,L:{kind:'tool',k}},`<b>${esc(U.TOOLS[k].n)}</b> <i>(left arm)</i><div>${esc(U.TOOLS[k].note)}</div>`)}
  let rr='';for(const k in U.REAR){rr+=add({...BASE,rear:k},`<b>${esc(U.REAR[k].n)}</b><div>${esc(U.REAR[k].note)}</div>`)}
  out.innerHTML=sec('Bodies','Each body comes with one of the ten armours (shown: composite plate). Base soldier: rifle, med kit, nothing on the back.',a)+
    sec('Weapon forms','Shown with kinetic ammo. DPS is at the form\'s best range against an unarmoured target.',f)+
    sec('Damage types','The white mark at the muzzle shows the ammo, which sets the damage type.',dm)+
    sec('Tools and shield','Tools take a hand: a soldier with a tool carries one weapon.',tl)+
    sec('Back items','Drawn behind the body.',rr);
  bind(units,28)}

/* ---------- in the HQ: real scale ---------- */
let placed=[],cvH=null,view={};
function hqView(){const r=rng(S.seed*3+1);placed=[];
  const RW=22,RH=13;
  for(const fac of['player','enemy'])for(let i=0;i<8;i++){const u=U.genUnit(r),k=fac==='player'?-1:1;
    placed.push({u,fac,x:k*(3+((i%2)*2.2+r()*2.5))+(k<0?-RW/2+5:RW/2-5)*0+k*2,y:-RH/2+1.6+i*1.45+r()*.3,rot:-k*PI/2})}
  out.innerHTML=`<div class="bw"><canvas id="hq" role="img" aria-label="Two squads in an HQ room at real scale"></canvas><div class="tip d" id="tip"></div></div><p class="note">One grid cell is one soldier's footprint. Zoom 1 is the HQ builder's scale (24 px per cell): body shape, weapon length and the white damage marks read there, armour textures do not. From about zoom 1.8 (43 px per cell) armour textures read too, so the battle camera should start around 2. Hover a soldier to check your read.</p>`;
  cvH=$('hq');const tip=$('tip');jobs=[drawHQ];run();
  cvH.addEventListener('mousemove',e=>{const b=cvH.getBoundingClientRect(),mx=e.clientX-b.left,my=e.clientY-b.top;let best=null,bd=1e9;
    for(const p of placed){const d=Math.hypot(view.ox+p.x*view.c-mx,view.oy+p.y*view.c-my);if(d<view.c*.9&&d<bd){bd=d;best=p}}
    if(!best){tip.style.display='none';return}tip.innerHTML=`<div><b style="color:${hex(COL[best.fac])}">${best.fac==='player'?'Player':'Enemy'} soldier</b></div>`+desc(best.u);
    tip.style.display='block';tip.style.left=Math.min(mx+14,b.width-290)+'px';tip.style.top=Math.max(6,Math.min(my+14,b.height-tip.offsetHeight-6))+'px'});
  cvH.addEventListener('mouseleave',()=>tip.style.display='none')}
function drawHQ(){const cv=cvH;if(!cv)return;const d=devicePixelRatio||1,w=cv.clientWidth,h=cv.clientHeight;cv.width=Math.round(w*d);cv.height=Math.round(h*d);
  const g=cv.getContext('2d');g.setTransform(d,0,0,d,0,0);const C=CELLPX*S.zoom;view={ox:w/2,oy:h/2,c:C};
  const m=mk(canvasPath(g),0x4c7a84,1,1);const RW=22,RH=13;
  g.save();g.translate(w/2,h/2);
  m.rect(0,0,RW*C,RH*C,{w:2,dim:1});m.line(-RW*C/2,0-C,-RW*C/2,C,{w:0});
  for(const[x,y]of[[-2,-3],[2,3],[0,0]]){m.rect(x*C,y*C,C*2.2,C*1.1,{dim:1,fill:.15});}
  for(const[x,y]of[[-1,-4.5],[1,4.5]]){m.rect(x*C,y*C,C*1.2,C*1.2,{dim:1,fill:.15});m.line(x*C-C*.6,y*C-C*.6,x*C+C*.6,y*C+C*.6,{dim:1,w:.6})}
  g.restore();
  for(const p of placed){g.save();g.translate(w/2+p.x*C,h/2+p.y*C);g.rotate(p.rot);const sc=C/22;g.scale(sc,sc);drawSoldier(mk(canvasPath(g),COL[p.fac],1,1/Math.max(.55,sc)),p.u,undefined,true);g.restore()}
  post(g,cv,d,C*d)}

function show(){
  document.querySelectorAll('[data-v]').forEach(b=>b.setAttribute('aria-pressed',b.dataset.v===S.view));
  document.querySelectorAll('[data-f]').forEach(b=>b.setAttribute('aria-pressed',b.dataset.f===S.fac));
  $('zoomL').hidden=S.view!=='hq';$('fac').hidden=S.view==='hq';$('seed').value=S.seed;cvH=null;
  ({soldiers,armour:armourView,parts:partsView,hq:hqView})[S.view]()}
document.querySelectorAll('[data-v]').forEach(b=>b.onclick=()=>{S.view=b.dataset.v;show()});
document.querySelectorAll('[data-f]').forEach(b=>b.onclick=()=>{S.fac=b.dataset.f;show()});
$('reroll').onclick=()=>{S.seed=1+Math.floor(Math.random()*99998);show()};
$('seed').onchange=e=>{S.seed=Math.max(1,parseInt(e.target.value)||1);show()};
$('glow').onchange=e=>{S.glow=e.target.checked;run()};
$('zoom').oninput=e=>{S.zoom=+e.target.value;run()};
let rt;addEventListener('resize',()=>{clearTimeout(rt);rt=setTimeout(run,120)});
show();
}
