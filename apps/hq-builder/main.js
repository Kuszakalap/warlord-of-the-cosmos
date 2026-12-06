// HQ builder UI (L5). Ported from the v1.5 artifact; rules and art come from typed modules.
import * as PIXI from 'pixi.js';
import * as H from '@/data/hq';
import { mk, canvasPath } from '@/shared/draw';
import { pixiPath } from '@/shared/draw/pixi';
import { drawBlock, drawDoor } from '@/render/art/hqArt';
const PI=Math.PI;
{
'use strict';
const {RULES,FN,MODS,K,DX,DY}=H;
const CELL=24,MODC=0xeaf6ff,SIDE={you:0x3fe0b0,ai:0xff6b57};
const $=id=>document.getElementById(id);
const esc=s=>String(s).replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
let sel=null,S={mode:'you',pers:'balanced',seed:1+Math.floor(Math.random()*9998),names:true,power:false,glow:true},st=null,held=null,hover=null,marks=new Set(),aiTimer=null,done=false;


/* ---------- Pixi scene ---------- */
const stageEl=$('stage');let app,world,gridG,glowL,mainL,overG,ghostG,animG,labelL,blur;
let view={x:0,y:0,s:1};
async function init(){
  app=new PIXI.Application();
  await app.init({resizeTo:stageEl,backgroundAlpha:0,antialias:true,resolution:Math.min(2,window.devicePixelRatio||1),autoDensity:true});
  stageEl.prepend(app.canvas);
  world=new PIXI.Container();app.stage.addChild(world);
  gridG=new PIXI.Graphics();world.addChild(gridG);
  glowL=new PIXI.Container();blur=new PIXI.BlurFilter({strength:5,quality:2});glowL.filters=[blur];glowL.blendMode='add';glowL.alpha=.75;world.addChild(glowL);
  mainL=new PIXI.Container();world.addChild(mainL);
  overG=new PIXI.Graphics();world.addChild(overG);
  animG=new PIXI.Graphics();world.addChild(animG);
  labelL=new PIXI.Container();world.addChild(labelL);
  ghostG=new PIXI.Graphics();world.addChild(ghostG);
  drawGrid();bindInput();
  app.ticker.add(tick);
  newDeal();
}
function drawGrid(){gridG.clear();const P=RULES.PLOT,C=CELL,W=P.w*C,Hh=P.h*C;
  gridG.rect(-40*C,-40*C,W+80*C,Hh+80*C).fill({color:0x000000,alpha:.35});gridG.rect(0,0,W,Hh).fill({color:0x0a1a20,alpha:1});
  for(let i=0;i<=P.w;i++)gridG.moveTo(i*C,0).lineTo(i*C,Hh);for(let i=0;i<=P.h;i++)gridG.moveTo(0,i*C).lineTo(W,i*C);gridG.stroke({width:1,color:0x3fe0b0,alpha:.07});
  const c=mk(pixiPath(gridG),0x3fe0b0,.55);c.dash=[8,6];c.rect(W/2,Hh/2,W,Hh,{w:1.2});
  const t=new PIXI.Text({text:`HQ plot ${P.w} × ${P.h} cells`,style:{fontFamily:'Inter, sans-serif',fontSize:12,fill:0x86a2a8}});t.position.set(4,Hh+6);t.resolution=3;gridG.addChild(t)}
const side=()=>S.mode==='ai'?SIDE.ai:SIDE.you;
function applyView(){world.position.set(view.x,view.y);world.scale.set(view.s)}
function fit(){
  let x0=1e9,y0=1e9,x1=-1e9,y1=-1e9;for(const k of st.occ.keys()){const[x,y]=k.split(',').map(Number);x0=Math.min(x0,x);y0=Math.min(y0,y);x1=Math.max(x1,x+1);y1=Math.max(y1,y+1)}
  if(x0>x1){x0=0;y0=0;x1=RULES.PLOT.w;y1=RULES.PLOT.h}
  const W=stageEl.clientWidth,Hh=stageEl.clientHeight,pad=3;const s=Math.min(2,Math.max(.35,Math.min(W/((x1-x0+pad*2)*CELL),Hh/((y1-y0+pad*2)*CELL))));
  view.s=s;view.x=W/2-(x0+x1)/2*CELL*s;view.y=Hh/2-(y0+y1)/2*CELL*s;applyView()}

let doorList=[],powerSet=new Set();
function redraw(){
  glowL.removeChildren().forEach(o=>o.destroy());mainL.removeChildren().forEach(o=>o.destroy());labelL.removeChildren().forEach(o=>o.destroy());
  doorList=H.doors(st);powerSet=H.powered(st);
  const cutBy=new Map();for(const d of doorList){for(const e of d.edges){add(cutBy,d.a,K(e.x,e.y)+':'+e.d);add(cutBy,d.b,K(e.x+DX[e.d],e.y+DY[e.d])+':'+((e.d+2)%4))}}
  for(const[id,pl]of st.placed){
    const b=st.byId.get(id),ctx=new PIXI.GraphicsContext(),c=mk(pixiPath(ctx),side());
    const unp=S.power&&!powerSet.has(id);
    drawBlock(c,b,pl.rot,{ox:pl.ox,oy:pl.oy,cut:cutBy.get(id)||new Set(),skip:(x,y,d)=>{const o=st.occ.get(K(x+DX[d],y+DY[d]));return!!o&&o>id},unpowered:unp});
    mainL.addChild(new PIXI.Graphics(ctx));glowL.addChild(new PIXI.Graphics(ctx));
    if(S.names){const R=H.rotData(b,pl.rot),a=R.anchor;const tx=new PIXI.Text({text:FN[b.fn].n,style:{fontFamily:'Inter, sans-serif',fontSize:10,fill:0xd3e6e8,align:'center'}});
      tx.anchor.set(.5,0);tx.position.set((pl.ox+a[0]+.5)*CELL,(pl.oy+a[1]+.5)*CELL+7);tx.alpha=.85;tx.resolution=3;labelL.addChild(tx)}
  }
  // doors
  const dctx=new PIXI.GraphicsContext(),dc=mk(pixiPath(dctx),side());
  for(const d of doorList)drawDoor(dc,d);
  mainL.addChild(new PIXI.Graphics(dctx));glowL.addChild(new PIXI.Graphics(dctx));
  glowL.visible=S.glow;
  drawOverlay();renderTray();renderSide();
}
const add=(m,k,v)=>{if(!m.has(k))m.set(k,new Set());m.get(k).add(v)};
function drawOverlay(){
  overG.clear();
  if(S.power)for(const[id,pl]of st.placed){if(powerSet.has(id))continue;const b=st.byId.get(id);for(const[x,y]of H.worldCells(b,pl.rot,pl.ox,pl.oy))overG.rect(x*CELL,y*CELL,CELL,CELL);overG.fill({color:0x000000,alpha:.45})}
  if(sel&&!held&&st.placed.has(sel)){const pl=st.placed.get(sel),b=st.byId.get(sel);for(const[x,y]of H.worldCells(b,pl.rot,pl.ox,pl.oy))overG.rect(x*CELL,y*CELL,CELL,CELL);overG.fill({color:0xeaf6ff,alpha:.08})}
  if(hover&&!held&&hover!==sel&&st.placed.has(hover)){const pl=st.placed.get(hover),b=st.byId.get(hover);for(const[x,y]of H.worldCells(b,pl.rot,pl.ox,pl.oy))overG.rect(x*CELL,y*CELL,CELL,CELL);overG.fill({color:side(),alpha:.07})}
}
let t0=0;
function tick(){
  t0+=app.ticker.deltaMS/1000;animG.clear();
  for(const[id,pl]of st.placed){const b=st.byId.get(id),R=H.rotData(b,pl.rot);
    if(FN[b.fn].t==='core'){const f=R.fx.find(f=>f.k==='antiwarp');if(f){const r=CELL*(.55+.12*Math.sin(t0*3));animG.circle((pl.ox+f.x)*CELL,(pl.oy+f.y)*CELL,r).stroke({width:1,color:side(),alpha:.5+.3*Math.sin(t0*3)})}}
    if(b.mods.includes('alarmed')&&Math.floor(t0*2.5)%2===0){const q=R.cells[(1*7919)%R.cells.length];animG.circle((pl.ox+q[0]+.5)*CELL,(pl.oy+q[1]+.5)*CELL,3).fill({color:MODC,alpha:.9})}}
}

/* ---------- ghost (held block following the pointer) ---------- */
let ghostAt=null;
function drawGhost(){
  ghostG.clear();$('why').style.display='none';if(!held||!ghostAt)return;
  const b=st.byId.get(held.id),R=H.rotData(b,held.rot),ox=ghostAt.x-R.anchor[0],oy=ghostAt.y-R.anchor[1];
  const res=H.check(st,b,held.rot,ox,oy);held.at={ox,oy,ok:res.ok};
  const c=mk(pixiPath(ghostG),res.ok?side():MODC,res.ok?.9:.6);if(!res.ok)c.dash=[4,3];
  drawBlock(c,b,held.rot,{ox,oy,wallMul:1.2});
  if(!res.ok&&ghostAt.sx!=null){const w=$('why');w.textContent=res.why;w.style.display='block';w.style.left=Math.min(ghostAt.sx+16,stageEl.clientWidth-290)+'px';w.style.top=Math.max(6,ghostAt.sy-36)+'px'}
}

/* ---------- input ---------- */
function toCell(ev){const r=app.canvas.getBoundingClientRect(),sx=ev.clientX-r.left,sy=ev.clientY-r.top,wx=(sx-view.x)/view.s,wy=(sy-view.y)/view.s;return{x:Math.floor(wx/CELL),y:Math.floor(wy/CELL),wx,wy,sx,sy}}
function doorAt(p){for(const d of doorList){if(!d.opt)continue;const mx=(d.p0[0]+d.p1[0])/2*CELL,my=(d.p0[1]+d.p1[1])/2*CELL;if(Math.hypot(p.wx-mx,p.wy-my)<CELL*.75)return d}return null}
function bindInput(){
  const cv=app.canvas;let drag=null;
  cv.addEventListener('contextmenu',e=>e.preventDefault());
  cv.addEventListener('pointerdown',e=>{if(e.button===2){if(held)rotate();return}cv.setPointerCapture(e.pointerId);drag={x:e.clientX,y:e.clientY,vx:view.x,vy:view.y,moved:false}});
  cv.addEventListener('pointermove',e=>{
    const p=toCell(e);
    if(drag&&(drag.moved||Math.hypot(e.clientX-drag.x,e.clientY-drag.y)>5)){drag.moved=true;view.x=drag.vx+e.clientX-drag.x;view.y=drag.vy+e.clientY-drag.y;applyView()}
    ghostAt=p;const h=st.occ.get(K(p.x,p.y))||null;if(h!==hover){hover=h;drawOverlay()}
    cv.style.cursor=held?'crosshair':doorAt(p)?'pointer':hover&&!locked()?'grab':'default';
    drawGhost()});
  cv.addEventListener('pointerup',e=>{const d=drag;drag=null;if(!d||d.moved||e.button!==0)return;click(toCell(e))});
  cv.addEventListener('wheel',e=>{e.preventDefault();const r=cv.getBoundingClientRect(),sx=e.clientX-r.left,sy=e.clientY-r.top,k=Math.exp(-e.deltaY*.0015),ns=Math.min(3,Math.max(.25,view.s*k));
    view.x=sx-(sx-view.x)*ns/view.s;view.y=sy-(sy-view.y)*ns/view.s;view.s=ns;applyView()},{passive:false});
  addEventListener('keydown',e=>{if(e.target.tagName==='INPUT')return;if(e.key==='r'||e.key==='R')rotate();if(e.key==='Escape')drop()});
}
const locked=()=>S.mode==='ai'&&aiTimer;
function click(p){
  if(locked()||done){const id=st.occ.get(K(p.x,p.y));if(id){sel=id;drawOverlay();renderInspect(id)}return}
  if(held){if(held.at&&held.at.ok){const b=st.byId.get(held.id);H.place(st,b,held.rot,held.at.ox,held.at.oy);sel=held.id;held=null;ghostG.clear();redraw();renderInspect(sel)}return}
  const d=doorAt(p);if(d){const r=H.toggleDoor(st,d.a,d.b);if(!r.ok)flash(r.why,p);redraw();return}
  const id=st.occ.get(K(p.x,p.y));if(id){sel=id;drawOverlay();renderInspect(id);hint()}
}
function flash(msg,p){const w=$('why');w.textContent=msg;w.style.display='block';w.style.left=Math.min(p.sx+16,stageEl.clientWidth-290)+'px';w.style.top=Math.max(6,p.sy-36)+'px';setTimeout(()=>{if(!held)w.style.display='none'},2200)}
function rotate(){if(!held)return;held.rot=(held.rot+1)%4;drawGhost();renderInspect(held.id)}
function drop(){if(!held)return;held=null;ghostG.clear();$('why').style.display='none';renderTray();hint()}
function hold(id){if(locked()||done)return;sel=id;held={id,rot:0};renderTray();renderInspect(id);hint();if(!ghostAt){const r=stageEl.getBoundingClientRect();ghostAt={x:Math.floor((r.width/2-view.x)/view.s/CELL),y:Math.floor((r.height/2-view.y)/view.s/CELL)}}drawGhost()}

/* ---------- tray, checklist, inspect ---------- */
const CATS=['Entry','Core','Network','Corridor','Defensive','Utility'];
function preview(cv,b){const g=cv.getContext('2d'),d=devicePixelRatio||1;cv.width=64*d;cv.height=64*d;const R=H.rotData(b,0),s=Math.min(56/(R.w*CELL),56/(R.h*CELL));
  g.setTransform(d*s,0,0,d*s,(64*d-R.w*CELL*d*s)/2,(64*d-R.h*CELL*d*s)/2);drawBlock(mk(canvasPath(g),side(),1,.9/s),b,0)}
function renderTray(){
  const left=st.set.filter(b=>!st.placed.has(b.id));
  $('left').textContent=`${left.length} of ${st.set.length} left`;
  $('rrLeft').textContent=`${st.rerolls} reroll${st.rerolls===1?'':'s'} left${marks.size?` · ${marks.size} marked`:''}`;
  $('reroll').disabled=!marks.size||st.rerolls<=0||locked()||done;
  let html='';const blocks=[];
  for(const cat of CATS){const list=left.filter(b=>FN[b.fn].cat===cat);if(!list.length)continue;html+=`<div class="cat" id="cat-${cat}">${cat}</div>`;
    for(const b of list){blocks.push(b);const F=FN[b.fn],R=H.rotData(b,0);
      html+=`<div class="card${held&&held.id===b.id?' held':''}" data-id="${b.id}" role="button" tabindex="0" aria-label="Pick up ${esc(F.n)}"><canvas data-p="${b.id}"></canvas><div><b>${esc(F.n)}</b><span>${esc(F.t)} · ${esc(H.SHAPE_NAME[b.kind])} · ${R.cells.length} cells</span>${b.mods.length?`<span><em>${b.mods.map(m=>esc(MODS[m].n)).join(', ')}</em></span>`:''}<label><input type="checkbox" data-m="${b.id}" ${marks.has(b.id)?'checked':''} ${st.rerolls<=0||done?'disabled':''}> mark for reroll</label></div></div>`}}
  if(!left.length)html='<p style="color:var(--mute);font-size:14px">Every block is on the map.</p>';
  $('chips').innerHTML=CATS.map(cat=>{const n=left.filter(b=>FN[b.fn].cat===cat).length;return n?`<button class="btn" data-cat="${cat}">${cat} ${n}</button>`:''}).join('');
  $('cards').innerHTML=html;
  for(const b of blocks)preview($('cards').querySelector(`canvas[data-p="${b.id}"]`),b);
}
function renderSide(){
  const cl=H.checklist(st);
  $('checks').innerHTML=cl.items.map(i=>`<li class="${i.ok?'ok':''}"><i aria-hidden="true">${i.ok?'✓':'✗'}</i><span>${esc(i.t)}</span><small>${esc(i.v||'')}</small></li>`).join('')+
    (S.power?`<li class="ok"><i aria-hidden="true">ϟ</i><span>Power reach, proposal: ${RULES.POWER_REACH} doors from a generator</span><small>${powerSet.size}/${st.placed.size}</small></li>`:'');
  $('confirm').disabled=!cl.ok||done||!!locked();hint();
}
function renderInspect(id){
  if(!id||!st.byId.has(id)){$('insp').innerHTML='Click a block on the map or in the set to see what it does. It stays here until you click another.';return}
  const b=st.byId.get(id),F=FN[b.fn],pl=st.placed.get(id),R=H.rotData(b,held&&held.id===id?held.rot:pl?pl.rot:0);
  const fx={};for(const f of b.fx)fx[H.FX_META[f.k].n]=(fx[H.FX_META[f.k].n]||0)+1;
  $('insp').innerHTML=`<b style="font-size:16px">${esc(F.n)}</b><br>${esc(F.t)} · ${esc(F.cat)} · ${esc(H.SHAPE_NAME[b.kind])} · ${R.cells.length} cells${b.g?' · always in the set':''}
    <ul>${F.act.map(a=>`<li>${esc(a)}</li>`).join('')}</ul>Fixtures: ${Object.entries(fx).map(([n,k])=>esc(k>1?`${n} ×${k}`:n)).join(', ')||'none'}
    ${b.mods.length?`<ul>${b.mods.map(m=>`<li><em>${esc(MODS[m].n)}</em>: ${esc(MODS[m].e)}</li>`).join('')}</ul>`:''}
    ${pl&&!locked()&&!done?`<div class="grp" style="margin-top:8px"><button class="btn" data-act="move">Move</button><button class="btn" data-act="back">Put back in set</button></div>`:held&&held.id===id?'<p style="margin:6px 0 0">Placing: click on the map, R to rotate, Esc to put back.</p>':''}`;
}
function hint(){
  const h=$('hint');
  if(done){h.innerHTML='HQ confirmed. Start a <b>New deal</b> to build another.';return}
  if(locked()){h.innerHTML=`The <b>${H.PERSONALITIES[S.pers].n}</b> AI is building with the same set and reroll rules. ${H.PERSONALITIES[S.pers].note}`;return}
  if(held)h.innerHTML='<b>Click</b> to place · <b>R</b> or right-click to rotate · <b>Esc</b> to put back';
  else if(!st.placed.size)h.innerHTML='Pick an <b>entry</b> from the set to start. Drag to pan, scroll to zoom.';
  else h.innerHTML='Pick a block from the set · click a placed block to inspect or move it · click a door with <b>white</b> hinges to open or close it';
}

/* ---------- modes ---------- */
function newDeal(){
  clearTimeout(aiTimer);aiTimer=null;done=false;held=null;sel=null;marks.clear();$('done').hidden=true;$('seed').value=S.seed;
  document.documentElement.style.setProperty('--side',S.mode==='ai'?'#ff6b57':'#3fe0b0');
  if(S.mode==='you'){st=H.newState(S.seed);fit();redraw();renderInspect(null);return}
  const res=H.aiBuild(S.seed,S.pers,3);st=H.newState(S.seed);
  st.set=res.dealt;st.byId=new Map(res.dealt.map(b=>[b.id,b]));st.rerolls=RULES.REROLLS-res.rerollsUsed;
  const tmp=res.st;let i=0;fitTo(tmp);redraw();renderInspect(null);
  const step=()=>{if(i>=res.steps.length){aiTimer=null;st.closed=new Set(res.st.closed);redraw();fit();renderSide();renderTray();return}const s=res.steps[i++];H.place(st,st.byId.get(s.id),s.rot,s.ox,s.oy);redraw();aiTimer=setTimeout(step,matchMedia('(prefers-reduced-motion: reduce)').matches?0:220)};
  aiTimer=setTimeout(step,300);
}
function fitTo(s2){const keep=st;st=s2;fit();st=keep}
$('mYou').onclick=()=>{S.mode='you';$('mYou').setAttribute('aria-pressed','true');$('mAI').setAttribute('aria-pressed','false');newDeal()};
$('pers').innerHTML=Object.entries(H.PERSONALITIES).map(([k,P])=>`<option value="${k}" title="${P.note}">${P.n}</option>`).join('');
$('pers').onchange=e=>{S.pers=e.target.value;S.mode='ai';$('mAI').setAttribute('aria-pressed','true');$('mYou').setAttribute('aria-pressed','false');newDeal()};
$('mAI').onclick=()=>{S.mode='ai';$('mAI').setAttribute('aria-pressed','true');$('mYou').setAttribute('aria-pressed','false');newDeal()};
$('deal').onclick=()=>{S.seed=1+Math.floor(Math.random()*9998);newDeal()};
$('seed').onchange=e=>{S.seed=Math.max(1,parseInt(e.target.value)||1);newDeal()};
$('rot').onclick=rotate;$('fit').onclick=()=>{if(held||!st.placed.size){const keep=st.occ;st.occ=new Map();fit();st.occ=keep}else fit()};
$('names').onchange=e=>{S.names=e.target.checked;redraw()};
$('glow').onchange=e=>{S.glow=e.target.checked;glowL.visible=S.glow};
$('reroll').onclick=()=>{if(H.reroll(st,[...marks])){marks.clear();redraw();renderInspect(sel)}};
$('cards').addEventListener('click',e=>{if(e.target.matches('input[data-m]')){const id=e.target.dataset.m;e.target.checked?marks.add(id):marks.delete(id);renderTray();return}if(e.target.closest('label'))return;const c=e.target.closest('.card');if(c)hold(c.dataset.id)});
$('chips').addEventListener('click',e=>{const b=e.target.closest('button[data-cat]');if(!b)return;const el=$('cat-'+b.dataset.cat),tray=$('tray'),beh=matchMedia('(prefers-reduced-motion: reduce)').matches?'auto':'smooth';if(!el)return;if(tray.scrollHeight>tray.clientHeight+4)tray.scrollTo({top:el.offsetTop-$('chips').offsetHeight-8,behavior:beh});else el.scrollIntoView({behavior:beh,block:'start'})});
$('insp').addEventListener('click',e=>{const a=e.target.closest('button[data-act]');if(!a||!sel||!st.placed.has(sel))return;const pl=st.placed.get(sel);H.unplace(st,sel);
  if(a.dataset.act==='move'){held={id:sel,rot:pl.rot};const P=st.byId.get(sel),R=H.rotData(P,pl.rot);ghostAt={x:pl.ox+R.anchor[0],y:pl.oy+R.anchor[1]};redraw();renderInspect(sel);drawGhost()}else{redraw();renderInspect(sel)}hint()});
$('cards').addEventListener('keydown',e=>{if((e.key==='Enter'||e.key===' ')&&e.target.classList.contains('card')){e.preventDefault();hold(e.target.dataset.id)}});
$('confirm').onclick=()=>{done=true;const json=JSON.stringify(H.exportLayout(st));
  $('done').hidden=false;$('done').innerHTML=`<b>HQ confirmed.</b> ${st.placed.size} blocks, ${doorList.length} doors (${doorList.filter(d=>d.opt&&!d.open).length} closed). Layout data for the battle prototype (paste it into the HQ battle's setup):<textarea readonly id="json"></textarea><button class="btn" id="copy" style="margin-top:6px">Copy layout</button>`;
  $('json').value=json;$('copy').onclick=async()=>{try{await navigator.clipboard.writeText(json);$('copy').textContent='Copied'}catch{$('json').select()}};renderSide();renderTray();hint()};
window.__dbg={drawBlock,mk,canvasPath,CELL,H};
init();
}
