// HQ battle, L5 Prototype 1: setup (side, HQ, roster, groups) and the battle screen.
// The simulation lives in src/sim (pure, deterministic); this file is UI only.
import * as H from '@/data/hq';
import { BODIES, FORMS, TOOLS, REAR, ARMOUR, DMG_INFO, strongVs, weakVs, unitStats } from '@/data/units';
import { mk, canvasPath } from '@/shared/draw';
import { drawSoldier } from '@/render/art/soldierArt';
import { drawBlock } from '@/render/art/hqArt';
import { BattleMap, MARGIN } from '@/sim/map';
import { Battle, TICK, ORDER_NAME, ACTIONS, other, SIM_VERSION } from '@/sim/battle';
import { MAX_UNITS } from '@/sim/roster';
const APP_VERSION = '1.8';
import { attackerAI, defenderAI } from '@/sim/ai';
import { newRoster, rerollType, setCount, total, autoGroups, groupsMatch, aiFill, GROUP_COLOURS } from '@/sim/roster';
import { PRESET_NAMES, PRESETS, autoPlan, planSummary } from '@/sim/plans';
import { BattleView, SIDE_COL } from '@/render/battleView';

const $ = (id) => document.getElementById(id);
const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
const hex = (n) => '#' + n.toString(16).padStart(6, '0');
const SIDE_NAME = { att: 'Attacker', def: 'Defender' };

/* ================= setup ================= */
const S = { side: 'att', hqSrc: 'ai', hqSeed: 1, json: '', bSeed: 1 + Math.floor(Math.random() * 9998), pace: 1 };
let hq = null, map = null, roster = null, groups = [];

function setSide(side) {
  S.side = side;
  document.documentElement.style.setProperty('--side', side === 'att' ? 'var(--att)' : 'var(--def)');
  $('sAtt').setAttribute('aria-pressed', side === 'att');
  $('sDef').setAttribute('aria-pressed', side === 'def');
  $('sideTxt').textContent = side === 'att'
    ? 'You start outside the HQ and see only rooms you have entered. Reach the command room and hold it for 60 s before the 15-minute timer runs out. Up to 15 soldiers in 3 types. Every door is locked: your soldiers breach them (a breaching tool is faster and destroys the door).'
    : 'You know your whole base and see attackers through your soldiers, turrets and cameras. Hold out until the timer runs out, or wipe the attackers out. Up to 15 soldiers in 5 types. Your soldiers pass your own locked doors; attackers must breach them.';
  roster = newRoster(side, S.bSeed);
  groups = autoGroups(roster);
  loadHQ();
  renderSetup();
}
function loadHQ() {
  $('hqJson').hidden = S.hqSrc !== 'json';
  try {
    if (S.hqSrc === 'json') {
      if (!S.json.trim()) { hq = null; $('hqMsg').textContent = 'Paste a layout to use your own HQ.'; return; }
      hq = H.importLayout(JSON.parse(S.json));
      const cl = H.checklist(hq);
      $('hqMsg').innerHTML = cl.ok ? `<span class="ok">Layout loaded: ${hq.placed.size} blocks.</span>` : '<span class="warn">This layout does not pass the builder checklist.</span>';
    } else {
      hq = H.aiHQ(S.hqSeed);
      $('hqMsg').textContent = `Balanced AI build for seed ${S.hqSeed}: ${hq.placed.size} blocks.` + (S.side === 'att' ? ' As the attacker you will only see the outline.' : '');
    }
    map = new BattleMap(hq);
  } catch (e) {
    hq = null; map = null;
    $('hqMsg').innerHTML = `<span class="warn">Could not read that layout (${esc(e.message)}).</span>`;
  }
  drawHQPreview();
}
/* ---------- deployment map (v1.5): building outline, entrances / barracks, click to place groups ---------- */
let activeGroup = 0, depMarkers = [];
/** Where groups may start: attackers at the entrances, defenders only in barracks (D99). */
function startOptions() {
  if (!map) return [];
  const M = map;
  if (S.side === 'att')
    return M.entryRooms.map((r) => {
      const room = M.rooms[r];
      const gx = room.gateOut.reduce((s, c) => s + M.cx(c), 0) / room.gateOut.length, gy = room.gateOut.reduce((s, c) => s + M.cy(c), 0) / room.gateOut.length;
      const ox = gx - room.cx, oy = gy - room.cy, L = Math.hypot(ox, oy) || 1;
      return { v: r, n: `${room.name} (${compass(room)})`, x: gx + (ox / L) * 2.5, y: gy + (oy / L) * 2.5 };
    });
  const bar = M.rooms.filter((r) => r.fn === 'barracks');
  return (bar.length ? bar : [M.rooms[M.coreRoom]]).map((r, i) => ({ v: r.idx, n: (r.fn === 'barracks' ? 'Barracks' : 'Command room') + (bar.length > 1 ? ' ' + (i + 1) : ''), x: r.cx, y: r.cy }));
}
function fixStarts() {
  const opts = startOptions();
  if (!opts.length) return;
  groups.forEach((g, i) => { if (!opts.some((o) => o.v === g.start)) g.start = opts[i % opts.length].v; });
}
function drawHQPreview() {
  const cv = $('hqPrev');
  if (!hq || !map) { cv.hidden = true; return; }
  cv.hidden = false;
  fixStarts();
  const M = map, side = S.side, col = SIDE_COL.def;
  const d = devicePixelRatio || 1, w = cv.clientWidth || 760, h = cv.clientHeight || 475;
  cv.width = w * d; cv.height = h * d;
  const g = cv.getContext('2d');
  g.setTransform(d, 0, 0, d, 0, 0);
  g.clearRect(0, 0, w, h);
  let x0 = 1e9, y0 = 1e9, x1 = -1e9, y1 = -1e9;
  for (const r of M.rooms) for (const c of r.cells) { x0 = Math.min(x0, M.cx(c)); y0 = Math.min(y0, M.cy(c)); x1 = Math.max(x1, M.cx(c)); y1 = Math.max(y1, M.cy(c)); }
  const pad = 6, s = Math.min(w / ((x1 - x0 + 2 * pad) * 24), h / ((y1 - y0 + 2 * pad) * 24));
  const tx = w / 2 - ((x0 + x1) / 2) * 24 * s, ty = h / 2 - ((y0 + y1) / 2) * 24 * s;
  const P = (x, y) => [tx + x * 24 * s, ty + y * 24 * s];
  g.save();
  g.setTransform(d * s, 0, 0, d * s, d * tx, d * ty);
  const c = mk(canvasPath(g), col, 1, 0.8 / s);
  if (side === 'def') {
    for (const [id, pl] of hq.placed) drawBlock(c, hq.byId.get(id), pl.rot, { ox: pl.ox + MARGIN, oy: pl.oy + MARGIN });
  } else {
    // attackers know only the outline and the entrances
    for (const r of M.rooms) for (const i of r.cells) {
      const x = i % M.W, y = Math.floor(i / M.W);
      c.rect((x + 0.5) * 24, (y + 0.5) * 24, 24, 24, { fill: 0.07, w: 0 });
      for (let dd = 0; dd < 4; dd++) {
        const j = M.step(i, dd);
        if (j >= 0 && M.room[j] >= 0) continue;
        const seg = [[x, y, x + 1, y], [x + 1, y, x + 1, y + 1], [x, y + 1, x + 1, y + 1], [x, y, x, y + 1]][dd];
        if (M.doorOn(i, dd) >= 0) continue;
        c.line(seg[0] * 24, seg[1] * 24, seg[2] * 24, seg[3] * 24, { w: 1.6 });
      }
    }
  }
  for (const D of M.doors) if (D.gate) c.line(D.p0[0] * 24, D.p0[1] * 24, D.p1[0] * 24, D.p1[1] * 24, { mod: 1, w: 3 });
  g.restore();
  // start markers with the groups placed there
  const opts = startOptions();
  depMarkers = opts.map((o) => { const [x, y] = P(o.x, o.y); return { ...o, sx: x, sy: y }; });
  g.font = '500 12px Inter, sans-serif';
  g.textAlign = 'center';
  for (const m of depMarkers) {
    const here = groups.map((gr, i) => ({ gr, i })).filter(({ gr }) => gr.start === m.v);
    if (side === 'def') {
      const room = M.rooms[m.v];
      g.fillStyle = 'rgba(63,224,176,.16)';
      for (const ci of room.cells) { const [px, py] = P(ci % M.W, Math.floor(ci / M.W)); g.fillRect(px, py, 24 * s + 0.5, 24 * s + 0.5); }
    }
    g.beginPath(); g.arc(m.sx, m.sy, 16, 0, Math.PI * 2);
    g.fillStyle = 'rgba(6,10,13,.85)'; g.fill();
    g.lineWidth = 2; g.strokeStyle = side === 'att' ? '#ff6b57' : '#3fe0b0'; g.stroke();
    g.fillStyle = '#eaf6ff'; g.fillText(side === 'att' ? '⇣' : '⌂', m.sx, m.sy + 4);
    g.fillStyle = '#d3e6e8'; g.fillText(m.n, m.sx, m.sy - 22);
    here.forEach(({ gr, i }, k) => {
      const cx = m.sx + (k - (here.length - 1) / 2) * 20, cy = m.sy + 28;
      g.fillStyle = gr.color ?? '#fff'; g.fillRect(cx - 8, cy - 8, 16, 16);
      g.lineWidth = i === activeGroup ? 2.5 : 1; g.strokeStyle = i === activeGroup ? '#ffffff' : '#000'; g.strokeRect(cx - 8, cy - 8, 16, 16);
    });
  }
  $('depTxt').textContent = side === 'att' ? 'you only know the outline and the entrances · pick a group, then click an entrance' : 'defenders deploy only in barracks · pick a group, then click a barracks';
  $('chips').innerHTML = groups.map((gr, i) => `<button class="chip" data-chip="${i}" aria-pressed="${i === activeGroup}" style="--gc:${gr.color}">${esc(gr.name)} <small>${esc(opts.find((o) => o.v === gr.start)?.n ?? '')}</small></button>`).join('');
}
$('hqPrev').addEventListener('click', (e) => {
  const r = $('hqPrev').getBoundingClientRect(), x = e.clientX - r.left, y = e.clientY - r.top;
  const m = depMarkers.find((mm) => Math.hypot(mm.sx - x, mm.sy - y) < 30);
  if (!m || !groups[activeGroup]) return;
  groups[activeGroup].start = m.v;
  activeGroup = (activeGroup + 1) % groups.length;
  renderSetup();
});
$('chips').addEventListener('click', (e) => { const b = e.target.closest('[data-chip]'); if (!b) return; activeGroup = +b.dataset.chip; drawHQPreview(); });
addEventListener('resize', () => { if (!$('setup').hidden) drawHQPreview(); });

function soldierCanvas(cv, lo, col) {
  const d = devicePixelRatio || 1, w = 96, h = 96;
  cv.width = w * d; cv.height = h * d;
  const g = cv.getContext('2d');
  g.setTransform(d, 0, 0, d, 0, 0);
  const sc = 1.45;
  g.translate(w / 2, h / 2 + 8);
  g.scale(sc, sc);
  drawSoldier(mk(canvasPath(g), col, 1, 1 / sc), lo);
}
function handTxt(h) {
  if (h.kind === 'both') return '';
  if (h.kind === 'tool') return esc(TOOLS[h.k].n);
  return `${esc(FORMS[h.k].n)} <em>${esc(DMG_INFO[h.dmg].n)}</em>`;
}
function loadoutHtml(lo) {
  const st = unitStats(lo);
  const L = handTxt(lo.L);
  return `<div class="d">${esc(BODIES[lo.body].n)}${lo.stealth ? ' + <em>stealth</em>' : ''} · ${esc(ARMOUR[lo.armour].n)} (stops ${esc(DMG_INFO[strongVs(lo.armour)].n)}, weak to ${esc(DMG_INFO[weakVs(lo.armour)].n)})<br>${handTxt(lo.R)}${L ? ' · ' + L : ''} · ${esc(REAR[lo.rear].n)}<br>HP ${st.hp} · speed ${st.speed} · ${st.bestDps} DPS at ${st.bestRange} cells<br>Auto plan: ${esc(autoPlan(lo).name.replace('Auto: ', ''))}</div>`;
}

function renderSetup() {
  const col = SIDE_COL[S.side];
  $('rosterTxt').textContent = `${total(roster)} of ${roster.max} soldiers · ${roster.side === 'def' ? '0–10 of each type · types 4 and 5 can be rerolled twice each' : 'each type can be rerolled twice'}`;
  $('types').innerHTML = roster.types.map((t, i) => `<div class="type"><canvas data-t="${i}" aria-label="${esc(t.name)}"></canvas><div><b>${i + 1}. ${esc(t.name)}</b>${loadoutHtml(t.loadout)}<div class="ctl"><span class="step"><button data-dec="${i}" aria-label="Fewer">−</button><span>${roster.counts[i]}</span><button data-inc="${i}" aria-label="More">+</button></span>${t.rerollsLeft > 0 ? `<button class="btn sm" data-rr="${i}">Reroll (${t.rerollsLeft} left)</button>` : ''}</div></div></div>`).join('');
  roster.types.forEach((t, i) => soldierCanvas($('types').querySelector(`canvas[data-t="${i}"]`), t.loadout, col));
  // groups
  fixStarts();
  const starts = startOptions();
  $('gHead').innerHTML = `<tr><th>Colour</th><th>Group</th>${roster.types.map((t, i) => `<th title="${esc(t.name)}">Type ${i + 1}</th>`).join('')}<th>Plan</th><th title="Automatic: the group does room actions on its own when needed">Room actions</th><th>${S.side === 'att' ? 'Entry' : 'Starts in'}</th><th></th></tr>`;
  $('gBody').innerHTML = groups.map((g, gi) => `<tr><td><input type="color" data-gcol="${gi}" value="${g.color ?? GROUP_COLOURS[gi % GROUP_COLOURS.length]}" aria-label="Group colour"></td><td><input type="text" data-gn="${gi}" value="${esc(g.name)}" aria-label="Group name"></td>${roster.types.map((_, i) => `<td><input type="number" min="0" max="${roster.perTypeMax}" data-gc="${gi}:${i}" value="${g.counts[i] ?? 0}" aria-label="Type ${i + 1} in this group"></td>`).join('')}<td><select data-gp="${gi}" aria-label="Plan"><option value="auto">Auto (from loadout)</option>${PRESET_NAMES.map((p) => `<option ${g.plan === p ? 'selected' : ''}>${esc(p)}</option>`).join('')}</select></td><td><select data-ga="${gi}" aria-label="Room actions"><option value="auto" ${g.acts !== 'manual' ? 'selected' : ''}>Automatic</option><option value="manual" ${g.acts === 'manual' ? 'selected' : ''}>Manual</option></select></td><td><button class="startbtn" data-gs="${gi}" title="Pick this group, then click a marker on the deployment map">📍 ${esc(starts.find((o) => o.v === g.start)?.n ?? 'choose on map')}</button></td><td><button class="btn sm" data-gx="${gi}" aria-label="Remove group">✕</button></td></tr>`).join('');
  validate();
  drawHQPreview();
  $('enemyTxt').textContent = `The AI ${S.side === 'att' ? 'defends with up to 15 soldiers in 5 types' : 'attacks with up to 15 soldiers in 3 types'}, fills its roster to the maximum and uses the same orders as you. You only learn what they field by seeing them.`;
}
function compass(r) {
  const cx = map.W / 2, cy = map.H / 2, a = Math.atan2(r.cy - cy, r.cx - cx);
  return ['east', 'south-east', 'south', 'south-west', 'west', 'north-west', 'north', 'north-east'][((Math.round(a / (Math.PI / 4)) % 8) + 8) % 8];
}
function validate() {
  const ok = groupsMatch(roster, groups) && total(roster) > 0 && !!hq;
  const sums = roster.counts.map((c, i) => groups.reduce((s, g) => s + (g.counts[i] ?? 0), 0) - c);
  const msg = !hq ? 'Load an HQ first.' : !groups.length ? 'Add at least one group.' : groups.length > 10 ? 'At most 10 groups.' : sums.some((v) => v) ? 'Every soldier must be in exactly one group: ' + sums.map((v, i) => (v ? `type ${i + 1} ${v > 0 ? '+' + v : v}` : '')).filter(Boolean).join(', ') : '';
  $('gMsg').innerHTML = msg ? `<span class="warn">${esc(msg)}</span>` : `<span class="ok">${groups.length} groups, ${total(roster)} soldiers.</span>`;
  $('start').disabled = !ok;
}

$('sAtt').onclick = () => setSide('att');
$('sDef').onclick = () => setSide('def');
document.querySelectorAll('input[name=hqsrc]').forEach((r) => (r.onchange = () => { S.hqSrc = r.value; loadHQ(); renderSetup(); }));
$('hqSeed').onchange = (e) => { S.hqSeed = Math.max(1, parseInt(e.target.value) || 1); loadHQ(); renderSetup(); };
$('hqJson').oninput = (e) => { S.json = e.target.value; loadHQ(); renderSetup(); };
$('bSeed').value = S.bSeed;
$('bSeed').onchange = (e) => { S.bSeed = Math.max(1, parseInt(e.target.value) || 1); roster = newRoster(S.side, S.bSeed); groups = autoGroups(roster); renderSetup(); };
$('types').addEventListener('click', (e) => {
  const t = e.target.closest('button');
  if (!t) return;
  if (t.dataset.inc) setCount(roster, +t.dataset.inc, roster.counts[+t.dataset.inc] + 1);
  else if (t.dataset.dec) setCount(roster, +t.dataset.dec, roster.counts[+t.dataset.dec] - 1);
  else if (t.dataset.rr) rerollType(roster, +t.dataset.rr);
  else return;
  groups = autoGroups(roster);
  renderSetup();
});
$('gBody').addEventListener('change', (e) => {
  const t = e.target;
  if (t.dataset.gn) groups[+t.dataset.gn].name = t.value;
  if (t.dataset.gc) { const [g, i] = t.dataset.gc.split(':').map(Number); groups[g].counts[i] = Math.max(0, parseInt(t.value) || 0); }
  if (t.dataset.gp) groups[+t.dataset.gp].plan = t.value;
  if (t.dataset.gcol) groups[+t.dataset.gcol].color = t.value;
  if (t.dataset.ga) groups[+t.dataset.ga].acts = t.value;
  validate();
  if (t.dataset.gcol || t.dataset.gn) drawHQPreview();
});
$('gBody').addEventListener('click', (e) => {
  const st = e.target.closest('button[data-gs]');
  if (st) { activeGroup = +st.dataset.gs; drawHQPreview(); $('hqPrev').scrollIntoView({ behavior: 'smooth', block: 'center' }); return; }
  const b = e.target.closest('button[data-gx]'); if (!b) return; groups.splice(+b.dataset.gx, 1); renderSetup();
});
$('gAuto').onclick = () => { groups = autoGroups(roster); renderSetup(); };
$('gAdd').onclick = () => { if (groups.length < 10) groups.push({ name: 'Group ' + (groups.length + 1), counts: roster.types.map(() => 0), plan: 'auto', start: -1, color: GROUP_COLOURS[groups.length % GROUP_COLOURS.length] }); renderSetup(); };
$('start').onclick = () => startBattle();
$('pace').onchange = (e) => { S.pace = +e.target.value; };

/* ================= battle ================= */
let B = null, view = null, curSetup = null, finalB = null, replay = null, speed = 1, acc = 0, lastT = 0, raf = 0, uiT = 0, lastSetup = null, followG = false;
const mySide = () => S.side;

async function startBattle(reuse) {
  const enemy = other(S.side);
  let setup = reuse;
  if (!setup) {
    const er = newRoster(enemy, S.bSeed + 1);
    aiFill(er);
    const mine = { roster: JSON.parse(JSON.stringify(roster)), groups: JSON.parse(JSON.stringify(groups)) };
    const theirs = { roster: er, groups: autoGroups(er) };
    setup = { hq: S.hqSrc === 'json' ? H.importLayout(JSON.parse(S.json)) : H.aiHQ(S.hqSeed), seed: S.bSeed, pace: S.pace, att: S.side === 'att' ? mine : theirs, def: S.side === 'def' ? mine : theirs };
    lastSetup = { side: S.side, hqSrc: S.hqSrc, json: S.json, hqSeed: S.hqSeed, bSeed: S.bSeed, pace: S.pace, roster: JSON.stringify(roster), groups: JSON.stringify(groups) };
  }
  curSetup = setup;
  replay = null;
  $('battle').classList.remove('replaying');
  $('rbar').hidden = true;
  B = new Battle(setup);
  B.ai[enemy] = enemy === 'att' ? attackerAI() : defenderAI();
  $('setup').hidden = true;
  $('battle').hidden = false;
  $('end').style.display = 'none';
  document.documentElement.style.setProperty('--side', S.side === 'att' ? 'var(--att)' : 'var(--def)');
  $('bSide').textContent = SIDE_NAME[S.side];
  if (view) { view.app.destroy(true, { children: true }); }
  view = new BattleView(B, S.side);
  await view.init($('stage'));
  view.names = $('names').checked;
  view.glow = $('glow').checked;
  const mine = B.groups.filter((g) => g.side === S.side);
  view.selected = -1;
  marksSig = '';
  if (S.side === 'att') { const c = B.groupCentre(mine[0]); view.focus(c.x, c.y + 4, 1.6); }
  bindStage();
  setSpeed(1);
  lastT = performance.now();
  cancelAnimationFrame(raf);
  raf = requestAnimationFrame(frame);
  renderGroups(true);
  renderInspect();
}

function frame(now) {
  raf = requestAnimationFrame(frame);
  const dt = Math.min(0.25, (now - lastT) / 1000);
  lastT = now;
  if (!B.outcome && !(replay && B.tickN >= replay.endTick)) {
    acc += dt * speed;
    let n = 0;
    while (acc >= TICK && n++ < 20 && !(replay && B.tickN >= replay.endTick)) { view.snapshot(); B.step(); acc -= TICK; }
    if (B.outcome && !replay) showEnd();
  }
  if (followG) { const g = B.groups[view.selected]; if (g && B.members(g).length) { const c = B.groupCentre(g); const W = view.app.renderer.width / view.app.renderer.resolution, Hh = view.app.renderer.height / view.app.renderer.resolution; view.view.x += (W / 2 - c.x * 24 * view.view.s - view.view.x) * 0.08; view.view.y += (Hh / 2 - c.y * 24 * view.view.s - view.view.y) * 0.08; view.apply(); } }
  view.render(Math.min(1, acc / TICK), now / 1000);
  uiT -= dt;
  if (uiT <= 0) { uiT = 0.2; renderTop(); renderGroups(); renderInspect(); renderLog(); if (!replay) updateMarks(); else { $('rSeek').value = B.tickN; $('rTime').textContent = `${fmt(B.t)} / ${fmt(replay.endTick * TICK)}`; } }
  else placeMarks();
}

function setSpeed(s) {
  speed = s;
  document.querySelectorAll('[data-sp]').forEach((b) => b.setAttribute('aria-pressed', +b.dataset.sp === s));
}
document.querySelectorAll('[data-sp]').forEach((b) => (b.onclick = () => setSpeed(+b.dataset.sp)));
let prevSpeed = 1;
addEventListener('keydown', (e) => {
  if ($('battle').hidden || e.target.tagName === 'INPUT') return;
  if (e.code === 'Space') { e.preventDefault(); if (speed) { prevSpeed = speed; setSpeed(0); } else setSpeed(prevSpeed); }
  if (/^Digit[0-9]$/.test(e.code)) { const k = (+e.code.slice(5) + 9) % 10; const g = B.groups.filter((x) => x.side === S.side)[k]; if (g) selectGroup(g.id); }
});
$('fitV').onclick = () => { followG = false; $('focusG').setAttribute('aria-pressed', 'false'); view.fitHQ(); };
$('focusG').onclick = () => { followG = !followG; $('focusG').setAttribute('aria-pressed', String(followG)); };
$('names').onchange = (e) => { if (view) view.names = e.target.checked; };
$('glow').onchange = (e) => { if (view) view.glow = e.target.checked; };
$('quit').onclick = () => { cancelAnimationFrame(raf); $('battle').hidden = true; $('setup').hidden = false; renderSetup(); };

function fmt(t) { const s = Math.max(0, Math.ceil(t)); return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`; }
function renderTop() {
  $('timer').textContent = fmt(B.timerMax - B.t);
  const show = S.side === 'def' || B.discovered[B.map.coreRoom] || B.capture > 0;
  $('capBar').style.width = (show ? B.capture * 100 : 0) + '%';
  $('capTxt').textContent = show ? Math.round(B.capture * 100) + ' %' : 'not found yet';
}

const STATE_TXT = { idle: 'idle', moving: 'moving', fighting: 'fighting', channelling: 'working', holding: 'holding', done: 'done', blocked: 'blocked' };
function orderText(g, o) {
  if (!o) return 'no order';
  let t = ORDER_NAME[o.kind];
  if (o.kind === 'action') t = ACTIONS[o.action].n;
  if (o.kind === 'breach') return t + ' (' + doorName(o.door) + ')';
  if (o.room !== undefined && o.room >= 0 && !['push', 'defend', 'retreat'].includes(o.kind)) t += ' → ' + B.map.rooms[o.room].name;
  if (o.group !== undefined) { const tg = B.groups[o.group]; t += ' → ' + (tg.side === S.side ? tg.name : 'enemy group'); }
  return t;
}
let groupsSig = '';
function cardStatus(g) {
  const o = g.pending ? g.pending.order : g.order;
  const breaching = B.members(g).some((u) => u.channel?.kind === 'breach') || (g.state === 'blocked' && g.reason === 'breaching a door');
  const st = g.pending ? 'order in 1 s' : breaching ? 'breaching a door' : STATE_TXT[g.state];
  return `<em>${esc(orderText(g, o))}</em> · ${esc(st)}${g.reason && g.state === 'blocked' && !breaching ? ` (${esc(g.reason)})` : ''}${g.queue.length ? `<br>then ${g.queue.map((q) => esc(orderText(g, q))).join(', then ')}` : ''}`;
}
/** Builds the cards once (or when forced) and afterwards only updates their text and bars, so clicks never land on a replaced button. */
function renderGroups(force) {
  const mine = B.groups.filter((g) => g.side === S.side);
  const sig = mine.map((g) => `${g.id}:${B.members(g).length > 0}:${g.id === view.selected}`).join('|');
  if (force || sig !== groupsSig || !$('groups').children.length) {
    if (!force && $('groups').contains(document.activeElement) && document.activeElement.tagName === 'INPUT') return;
    groupsSig = sig;
    $('groups').innerHTML = mine.map((g) => {
      const m = B.members(g);
      const acts = S.side === 'att' ? [['push', 'Push to core'], ['stop', 'Stop']] : [['defend', 'Defend core'], ['fallback', 'Fall back'], ['stop', 'Stop']];
      return `<div class="gcard ${g.id === view.selected ? 'sel' : ''} ${m.length ? '' : 'dead'}" data-g="${g.id}" style="--gc:${g.color}"><div class="t"><label class="sw" title="Group colour: click to change"><input type="color" value="${g.color}" data-col="${g.id}" aria-label="Colour of ${esc(g.name)}"></label><b>${esc(g.name)}</b><span class="mute n" style="font-size:12.5px"></span></div>
        <div class="o"></div><div class="hp">${g.units.map(() => '<i><s></s></i>').join('')}</div>
        ${m.length ? `<div class="acts">${acts.map(([k, n]) => `<button class="btn sm" data-o="${k}" data-g="${g.id}" title="Shift: add to queue">${n}</button>`).join('')}<button class="btn sm" data-acts="${g.id}" title="Click to switch. Automatic: the group does room actions on its own when needed. Manual: click the group's icon for the action buttons.">Room actions: ${g.acts === 'auto' ? 'automatic' : 'manual'}</button></div>` : ''}</div>`;
    }).join('');
  }
  for (const card of $('groups').children) {
    const g = B.groups[+card.dataset.g];
    const m = B.members(g);
    card.querySelector('.n').textContent = `${m.length}/${g.units.length}`;
    const st = cardStatus(g);
    const o = card.querySelector('.o');
    if (o.innerHTML !== st) o.innerHTML = st;
    card.querySelectorAll('.hp s').forEach((el, i) => { const u = B.units[g.units[i]]; el.style.width = (u.alive && !u.retreated ? (u.hp / u.maxHp) * 100 : 0) + '%'; });
  }
}
$('groups').addEventListener('click', (e) => {
  if (e.target.closest('label.sw')) return;
  const ta = e.target.closest('button[data-acts]');
  if (ta) { const g = B.groups[+ta.dataset.acts]; g.acts = g.acts === 'auto' ? 'manual' : 'auto'; const spec = groups[B.groups.filter((x) => x.side === S.side).indexOf(g)]; if (spec) spec.acts = g.acts; renderGroups(true); marksSig = ''; return; }
  const b = e.target.closest('button[data-o]');
  if (b) { B.issue(+b.dataset.g, { kind: b.dataset.o }, e.shiftKey); marksSig = ''; return; }
  const c = e.target.closest('.gcard');
  if (c) { selectGroup(+c.dataset.g); const g = B.groups[+c.dataset.g]; if (B.members(g).length) { const p = B.groupCentre(g); view.focus(p.x, p.y, Math.max(view.view.s, 1.6)); } }
});
$('groups').addEventListener('input', (e) => {
  const t = e.target;
  if (!t.dataset.col) return;
  B.groups[+t.dataset.col].color = t.value;
  const spec = groups[B.groups.filter((g) => g.side === S.side).indexOf(B.groups[+t.dataset.col])];
  if (spec) spec.color = t.value;
  t.closest('.gcard').style.setProperty('--gc', t.value);
  marksSig = '';
});
$('groups').addEventListener('change', () => renderGroups(true));
function selectGroup(id) { view.selected = view.selected === id ? -1 : id; inspectRoom = -1; renderGroups(true); renderInspect(); }

let inspectRoom = -1, inspSig = '';
function renderInspect() {
  let html = '';
  const M = B.map;
  if (inspectRoom >= 0) {
    const r = M.rooms[inspectRoom];
    const known = S.side === 'def' || B.discovered[r.idx];
    html = `<h3>${known ? esc(r.name) : 'Undiscovered room'}</h3>`;
    if (known) {
      const F = H.FN[r.fn];
      html += `<div class="mute" style="font-size:13px">${esc(F.t)}${r.mods.length ? ' · ' + r.mods.map((m) => `<em>${esc(H.MODS[m].n)}</em>`).join(', ') : ''}${r.idx === M.coreRoom ? ' · <em>capture point</em>' : ''}</div><ul style="padding-left:18px;margin:6px 0;font-size:13px;color:var(--mute)">${F.act.map((a) => `<li>${esc(a)}</li>`).join('')}</ul>`;
      const fx = {};
      for (const fi of r.fixtures) { const f = M.fixtures[fi]; const n = H.FX_META[f.k].n + (f.toppled ? ' (on its side)' : f.destroyed ? ' (wrecked)' : ''); fx[n] = (fx[n] || 0) + 1; }
      html += `<div class="mute" style="font-size:13px">Fixtures: ${Object.entries(fx).map(([n, k]) => esc(k > 1 ? `${n} ×${k}` : n)).join(', ') || 'none'}</div>`;
      html += `<p class="mute" style="font-size:12.5px">In this prototype the actions that work are: ${Object.values(ACTIONS).map((a) => a.n).join(', ')}. Right-click the room with a group selected.</p>`;
    } else html += '<p class="mute" style="font-size:13px">Send a group in to find out what it is (Discover).</p>';
  } else {
    const g = B.groups[view.selected];
    if (g) {
      const m = g.units.map((id) => B.units[id]);
      html = `<h3>${esc(g.name)}</h3><div class="mute" style="font-size:13px">Plan: ${esc(g.planName)} · ${esc(orderText(g, g.order))}</div>`;
      html += m.map((u) => {
        const w = u.weapons[u.wi];
        const ph = u.plan.phases.length > 1 ? ` · phase ${u.phase + 1}/${u.plan.phases.length}` : '';
        const state = !u.alive ? 'down' : u.retreated ? 'left the HQ' : u.channel ? (u.channel.kind === 'heal' ? 'healing' : u.channel.kind === 'breach' ? 'breaching' : 'working') : u.fallingBack ? 'falling back' : u.target >= 0 ? 'firing' : u.path.length > u.pathI ? 'moving' : 'in position';
        return `<div class="u"><b>${esc(u.name)}</b> · ${u.alive ? Math.ceil(u.hp) + ' HP' : '—'} · ${esc(state)}<br>${w ? esc(FORMS[w.k].n) + ' ' + esc(DMG_INFO[w.dmg].n) : ''} · ${esc(u.plan.name)}${ph}<br><span style="font-size:11.5px">${esc(planSummary(u.plan))} · cover ${esc(u.s.cover)} · ${esc(u.s.place)}</span></div>`;
      }).join('');
    } else html = '<p class="mute" style="font-size:13.5px"><b>Drag a group\'s icon</b> to the room it should go to (an undiscovered room = discover it; a room with enemies = clear it), onto an enemy to attack, or outside the HQ to retreat through the nearest entrance. Hold Shift while dropping to queue. Groups do room actions on their own when needed; set a group to manual on its card, then click its icon for the buttons. Attackers must breach every door: <b>drop the group\'s icon on the door itself</b> to force it (Push also breaches on its own). Anyone can breach; a breaching tool is faster and destroys the door; forced doors can be relocked from the security office. Damage labels show the shooter\'s group colour, the damage, and how well it went through the armour (×1.3 green = strong, ×0.7 red = resisted).</p>';
  }
  if (html !== inspSig) { inspSig = html; $('insp').innerHTML = html; }
}
let logN = -1;
function renderLog() {
  const ev = B.events.filter((e) => e.side === 'both' || e.side === S.side);
  if (ev.length === logN) return;
  logN = ev.length;
  $('log').innerHTML = ev.slice(-60).reverse().map((e) => `<div><b>${fmt(e.t)}</b>${esc(e.text)}</div>`).join('');
}

function showEnd() {
  const o = B.outcome;
  const win = (o === 'captured') === (S.side === 'att');
  const title = o === 'captured' ? 'Command room taken' : o === 'repelled' ? 'Attack repelled' : 'Timer ran out';
  const sub = o === 'captured' ? 'The attackers hold the command room: the planet is captured.' : o === 'repelled' ? 'No attackers are left inside the HQ. The invasion falls back to the planetside battle.' : 'Defender reinforcements arrive: the invasion fails.';
  const r = B.result();
  const lost = (side) => B.units.filter((u) => u.side === side && u.kind === 'soldier' && !u.alive).length;
  $('endBox').innerHTML = `<h2 style="color:${win ? 'var(--side)' : 'var(--w)'}">${win ? 'Victory' : 'Defeat'}: ${esc(title)}</h2><p class="mute">${esc(sub)}</p><p>Time ${fmt(r.elapsed)} · attackers lost ${lost('att')}, retreated ${r.retreated.length} · defenders lost ${lost('def')} · rooms discovered ${r.discoveredRooms}</p><div class="row"><button class="btn go" id="replay">Watch replay</button><button class="btn" id="again">Rematch (same setup)</button><button class="btn" id="back">Back to setup</button><button class="btn" id="look">Look at the map</button></div>`;
  $('end').style.display = 'flex';
  $('again').onclick = () => rematch();
  $('replay').onclick = () => startReplay();
  $('back').onclick = () => $('quit').click();
  $('look').onclick = () => ($('end').style.display = 'none');
}
/* ---------- replay (v1.5): the battle is deterministic, so the order log replays it exactly ---------- */
function startReplay() {
  finalB = B;
  replay = { log: B.orderLog.slice(), endTick: B.tickN };
  $('end').style.display = 'none';
  $('battle').classList.add('replaying');
  $('rbar').hidden = false;
  $('rSeek').max = replay.endTick;
  seekReplay(0);
  setSpeed(1);
}
function seekReplay(tick) {
  if (!B.replay || tick < B.tickN) {
    B = new Battle(curSetup);
    B.replay = replay.log;
    for (const g of B.groups) { const f = finalB.groups[g.id]; if (f) g.color = f.color; }
  }
  while (B.tickN < tick && !B.outcome) B.step();
  view.setBattle(B);
  view.reveal = $('rAll').checked;
  marksSig = ''; groupsSig = ''; logN = -1;
  $('marks').innerHTML = '';
  renderGroups(true);
}
$('rSeek').addEventListener('input', (e) => seekReplay(+e.target.value));
$('rAll').addEventListener('change', (e) => { view.reveal = e.target.checked; view.setBattle(B); });
$('rExit').onclick = () => {
  replay = null;
  B = finalB;
  view.setBattle(B);
  view.reveal = false;
  $('battle').classList.remove('replaying');
  $('rbar').hidden = true;
  marksSig = ''; groupsSig = ''; logN = -1;
  renderGroups(true);
  showEnd();
};
function rematch() {
  Object.assign(S, { side: lastSetup.side, hqSrc: lastSetup.hqSrc, json: lastSetup.json, hqSeed: lastSetup.hqSeed, bSeed: lastSetup.bSeed, pace: lastSetup.pace });
  roster = JSON.parse(lastSetup.roster);
  groups = JSON.parse(lastSetup.groups);
  startBattle();
}

/* ---------- map input: pan, zoom, hover, inspect ---------- */
let stageBound = false, drag = null;
function bindStage() {
  if (stageBound) return;
  stageBound = true;
  const st = $('stage');
  st.addEventListener('contextmenu', (e) => e.preventDefault());
  st.addEventListener('pointerdown', (e) => {
    if (e.target.closest('.tok') || e.target.closest('.actpop') || e.target.closest('.end')) return;
    if (e.button !== 0) return;
    st.setPointerCapture(e.pointerId);
    drag = { x: e.clientX, y: e.clientY, vx: view.view.x, vy: view.view.y, moved: false };
  });
  st.addEventListener('pointermove', (e) => {
    if (drag && (drag.moved || Math.hypot(e.clientX - drag.x, e.clientY - drag.y) > 5)) {
      drag.moved = true; followG = false;
      view.view.x = drag.vx + e.clientX - drag.x; view.view.y = drag.vy + e.clientY - drag.y; view.apply();
    }
    if (!tokDrag && !e.target.closest('.tok')) hover(e);
  });
  st.addEventListener('pointerup', (e) => { const d = drag; drag = null; if (!d || d.moved || e.button !== 0) return; click(e); });
  st.addEventListener('pointerleave', () => { $('tip').style.display = 'none'; view.hoverRoom = -1; });
  st.addEventListener('wheel', (e) => {
    e.preventDefault();
    const r = st.getBoundingClientRect(), sx = e.clientX - r.left, sy = e.clientY - r.top, v = view.view;
    const ns = Math.min(4, Math.max(0.4, v.s * Math.exp(-e.deltaY * 0.0015)));
    v.x = sx - ((sx - v.x) * ns) / v.s; v.y = sy - ((sy - v.y) * ns) / v.s; v.s = ns; view.apply();
  }, { passive: false });
  bindTokens();
}
function local(e) { const r = $('stage').getBoundingClientRect(); return { sx: e.clientX - r.left, sy: e.clientY - r.top }; }
/** Door names for the player: "Main gate" or "Barracks / Corridor". Unknown rooms stay unnamed. */
function doorName(di) {
  const D = B.map.doors[di];
  if (!D) return 'door';
  const nm = (r) => (r < 0 ? 'outside' : S.side === 'def' || B.discovered[r] ? B.map.rooms[r].name : 'unknown room');
  if (D.gate) return S.side === 'def' || B.discovered[D.a] ? B.map.rooms[D.a].name + ' entrance' : 'an entrance';
  return nm(D.a) + ' / ' + nm(D.b);
}
/** The closed door under the cursor that this side may order breached, or -1 (D105: drop the group on the door). */
function doorAt(p) {
  if (S.side !== 'att') return -1;
  const M = B.map;
  let best = -1, bd = 0.85;
  for (const D of M.doors) {
    if (D.state === 'breached' || D.state === 'destroyed') continue;
    // only doors the attackers know about: entrances and doors of rooms they have entered
    if (!D.gate && !B.discovered[D.a] && !B.discovered[D.b]) continue;
    const [x0, y0] = D.p0, [x1, y1] = D.p1;
    const L2 = (x1 - x0) ** 2 + (y1 - y0) ** 2 || 1;
    const t = Math.max(0, Math.min(1, ((p.x - x0) * (x1 - x0) + (p.y - y0) * (y1 - y0)) / L2));
    const d = Math.hypot(p.x - (x0 + t * (x1 - x0)), p.y - (y0 + t * (y1 - y0)));
    if (d < bd) { bd = d; best = D.idx; }
  }
  return best;
}
function pickAt(e) {
  const { sx, sy } = local(e);
  const p = view.toCell(sx, sy);
  let unit = null, bd = 0.7;
  for (const u of B.units) {
    if (!u.alive || u.retreated) continue;
    if (u.side !== S.side && !B.seen[S.side].has(u.id)) continue;
    const d = Math.hypot(u.x - p.x, u.y - p.y);
    if (d < bd) { bd = d; unit = u; }
  }
  const c = B.map.cellAt(p.x, p.y);
  const room = c >= 0 ? B.map.room[c] : -1;
  const roomVis = room >= 0 && (S.side === 'def' || B.knownShape[room]);
  return { p, unit, room: roomVis ? room : -1, sx, sy };
}
function hover(e) {
  const h = pickAt(e);
  view.hoverRoom = h.room;
  const tip = $('tip');
  let html = '';
  if (h.unit) {
    const u = h.unit;
    const mine = u.side === S.side;
    const g = B.groups[u.group];
    html = `<b style="color:${mine && g ? g.color : hex(SIDE_COL[u.side])}">${mine ? esc(g?.name ?? '') : u.kind === 'turret' ? 'Turret' : 'Enemy soldier'}</b> · ${Math.ceil(u.hp)} HP${u.kind === 'soldier' ? `<br>${esc(BODIES[u.lo.body].n)} · ${esc(ARMOUR[u.lo.armour].n)}<br>${handTxt(u.lo.R)}${u.lo.L.kind !== 'both' ? ' · ' + handTxt(u.lo.L) : ''}` : ''}`;
  } else if (h.room >= 0) {
    const r = B.map.rooms[h.room];
    html = S.side === 'def' || B.discovered[r.idx] ? `<b>${esc(r.name)}</b>${r.mods.length ? ' · ' + r.mods.map((m) => esc(H.MODS[m].n)).join(', ') : ''}` : '<b>Undiscovered room</b>';
  }
  if (!html) { tip.style.display = 'none'; return; }
  tip.innerHTML = html;
  tip.style.display = 'block';
  const W = $('stage').clientWidth;
  tip.style.left = Math.min(h.sx + 14, W - 300) + 'px';
  tip.style.top = h.sy + 14 + 'px';
}
function click(e) {
  const h = pickAt(e);
  if (h.unit && h.unit.side === S.side && h.unit.group >= 0) { selectGroup(h.unit.group); return; }
  if (h.room >= 0) { inspectRoom = h.room; renderInspect(); }
}

/* ---------- group icons: drag a group's icon to where it should go (D91 revised, user 2026-12-05) ----------
   A see-through icon per group sits in the room the group is heading into next (D110): on a long move it jumps
   room by room along the way until the group reaches its destination. Drag it to another room: Move (Discover if
   undiscovered, Clear if enemies are seen there). Drop it on an enemy: Attack. Drop it outside the HQ:
   Retreat through the nearest entrance. Drop it on a closed door (attackers): Breach that door (D105).
   Shift while dropping queues. Click an icon for its details and,
   for groups with manual room actions, the action buttons. */
let marksSig = '', tokDrag = null, actSig = '';
function tokenPos(g, idxInRoom) {
  const r = B.stepRoom(g);
  const M = B.map;
  if (r >= 0) return { x: M.rooms[r].cx, y: M.rooms[r].cy, ox: 0, oy: (idxInRoom - 0.5) * 26 - 8 };
  const c = B.groupCentre(g);
  return { x: c.x, y: c.y - 1.6, ox: 0, oy: -idxInRoom * 26 };
}
function shortName(g) { return g.name.length > 18 ? g.name.slice(0, 17) + '…' : g.name; }
function updateMarks() {
  const host = $('marks');
  const mine = B.groups.filter((g) => g.side === S.side && B.members(g).length);
  const sig = mine.map((g) => `${g.id}:${g.color}:${g.acts}:${g.id === view.selected}`).join('|');
  if (sig !== marksSig) {
    marksSig = sig;
    host.innerHTML = mine.map((g) => `<div class="tok ${g.id === view.selected ? 'sel' : ''}" data-g="${g.id}" style="--gc:${g.color}" role="button" tabindex="0" aria-label="${esc(g.name)}: drag to a room to move"><span class="nm">${esc(shortName(g))}</span><span class="ct"></span></div>`).join('') + '<div class="actpop" id="actpop"></div><div class="droptip" id="droptip"></div>';
  }
  for (const el of host.querySelectorAll('.tok')) {
    const g = B.groups[+el.dataset.g];
    const m = B.members(g);
    const ct = el.querySelector('.ct');
    const busy = m.some((u) => u.channel && u.channel.kind !== 'heal');
    const txt = `${m.length}${g.state === 'fighting' ? ' ✦' : busy ? ' ⋯' : g.pending ? ' ·' : ''}`;
    if (ct.textContent !== txt) ct.textContent = txt;
  }
  renderActPop();
  placeMarks();
}
function placeMarks() {
  const v = view.view, C = 24 * v.s, host = $('marks');
  const perRoom = new Map();
  for (const el of host.querySelectorAll('.tok')) {
    const g = B.groups[+el.dataset.g];
    if (!g) continue;
    const r = B.stepRoom(g);
    const k = perRoom.get(r) ?? 0;
    perRoom.set(r, k + 1);
    if (tokDrag && tokDrag.gid === g.id && tokDrag.moved) continue;
    const p = tokenPos(g, k);
    el.dataset.x = v.x + p.x * C + p.ox;
    el.dataset.y = v.y + p.y * C + p.oy;
    el.style.transform = `translate(${(+el.dataset.x).toFixed(1)}px,${(+el.dataset.y).toFixed(1)}px) translate(-50%,-50%)`;
  }
  const pop = $('actpop');
  if (pop && pop.dataset.g) {
    const el = host.querySelector(`.tok[data-g="${pop.dataset.g}"]`);
    if (el) pop.style.transform = `translate(${(+el.dataset.x).toFixed(1)}px,${(+el.dataset.y + 16).toFixed(1)}px) translate(-50%,0)`;
  }
}
/** Room-action buttons under the selected group's icon (manual groups, or to force an action now). */
function renderActPop() {
  const pop = $('actpop');
  if (!pop) return;
  const g = B.groups[view.selected];
  let html = '';
  if (g && g.side === S.side && B.members(g).length) {
    const r = B.groupRoom(g);
    const acts = r >= 0 ? B.actionsFor(g, r) : [];
    html = acts.map((k) => `<button class="pa" data-a="${k}" data-r="${r}">${esc(ACTIONS[k].n)}</button>`).join('');
    if (g.acts === 'auto' && acts.length) html = `<span class="mute">auto: </span>` + html;
  }
  const sig = (g?.id ?? -1) + html;
  if (sig === actSig) return;
  actSig = sig;
  pop.innerHTML = html;
  pop.dataset.g = html ? String(g.id) : '';
  pop.style.display = html ? 'flex' : 'none';
}
/** What dropping a group's icon at this point would order. */
function dropOrder(g, e) {
  const h = pickAt(e);
  const M = B.map;
  if (h.unit && h.unit.side !== S.side && h.unit.group >= 0) return { o: { kind: 'attack', group: h.unit.group }, txt: 'Attack this enemy group' };
  const door = doorAt(h.p);
  if (door >= 0) return { o: { kind: 'breach', door }, txt: 'Breach this door (' + doorName(door) + ')', door };
  if (h.room >= 0) {
    const r = h.room;
    if (r === B.groupRoom(g) && !(g.order && g.order.room !== undefined && g.order.room !== r)) return { o: { kind: 'hold', room: r }, txt: 'Hold here' };
    const undisc = S.side === 'att' && !B.discovered[r];
    const enemies = [...B.seen[S.side]].some((id) => B.roomOf(B.units[id]) === r);
    const name = undisc ? 'the undiscovered room' : M.rooms[r].name;
    if (undisc) return { o: { kind: 'discover', room: r }, txt: 'Discover ' + name };
    if (enemies) return { o: { kind: 'clear', room: r }, txt: 'Clear ' + name + ' (enemies seen)' };
    return { o: { kind: 'move', room: r }, txt: 'Move to ' + name };
  }
  const c = M.cellAt(h.p.x, h.p.y);
  if (S.side === 'att' && c >= 0 && M.room[c] === -1 && B.members(g).some((u) => B.roomOf(u) >= 0)) {
    const e2 = M.entryRooms.slice().sort((a, b) => Math.hypot(M.rooms[a].cx - h.p.x, M.rooms[a].cy - h.p.y) - Math.hypot(M.rooms[b].cx - h.p.x, M.rooms[b].cy - h.p.y))[0];
    return { o: { kind: 'retreat', room: e2 }, txt: 'Retreat out through ' + M.rooms[e2].name };
  }
  return null;
}
function bindTokens() {
  const host = $('marks');
  host.addEventListener('pointerdown', (e) => {
    const pa = e.target.closest('.pa');
    if (pa) { const g = B.groups[view.selected]; if (g) { B.issue(g.id, { kind: 'action', room: +pa.dataset.r, action: pa.dataset.a }, e.shiftKey); renderGroups(true); } e.stopPropagation(); return; }
    const t = e.target.closest('.tok');
    if (!t) return;
    e.preventDefault(); e.stopPropagation();
    t.setPointerCapture(e.pointerId);
    tokDrag = { gid: +t.dataset.g, el: t, sx: e.clientX, sy: e.clientY, moved: false };
  });
  host.addEventListener('pointermove', (e) => {
    if (!tokDrag) return;
    if (!tokDrag.moved && Math.hypot(e.clientX - tokDrag.sx, e.clientY - tokDrag.sy) < 5) return;
    tokDrag.moved = true;
    const { sx, sy } = local(e);
    tokDrag.el.classList.add('drag');
    tokDrag.el.style.transform = `translate(${sx}px,${sy}px) translate(-50%,-50%)`;
    const g = B.groups[tokDrag.gid];
    const d = dropOrder(g, e);
    const h = pickAt(e);
    view.hoverRoom = d && d.door !== undefined ? -1 : h.room;
    view.hoverDoor = d && d.door !== undefined ? d.door : -1;
    const tip = $('droptip');
    tip.textContent = d ? d.txt + (e.shiftKey ? ' (queued)' : '') : (S.side === 'att' ? 'Drop on a room, a door to breach it, an enemy, or outside to retreat' : 'Drop on a room, an enemy, or outside');
    tip.style.display = 'block';
    const tw = tip.offsetWidth, sw = host.clientWidth;
    tip.style.transform = `translate(${sx + 14 + tw > sw ? sx - 14 - tw : sx + 14}px,${sy + 16}px)`;
    tip.style.setProperty('--gc', g.color);
  });
  const end = (e) => {
    if (!tokDrag) return;
    const d = tokDrag;
    tokDrag = null;
    d.el.classList.remove('drag');
    $('droptip').style.display = 'none';
    view.hoverRoom = -1;
    view.hoverDoor = -1;
    const g = B.groups[d.gid];
    if (!d.moved) { selectGroup(d.gid); return; }
    const o = e.type === 'pointerup' ? dropOrder(g, e) : null;
    if (o) { B.issue(g.id, o.o, e.shiftKey); renderGroups(true); }
    placeMarks();
  };
  host.addEventListener('pointerup', end);
  host.addEventListener('pointercancel', end);
}

// version stamp: app and simulation must match (a stale cache or local checkout can mix them)
{
  const ok = SIM_VERSION === APP_VERSION && MAX_UNITS === 15;
  const p = document.querySelector('#setup header p');
  p.insertAdjacentHTML('beforeend', ` <span class="${ok ? 'mute' : 'warn'}" style="white-space:nowrap">Build ${APP_VERSION} · sim ${SIM_VERSION ?? 'old'}${ok ? '' : ' · out of date: some files are from an older version. Reload without cache, or pull the branch and restart the dev server.'}</span>`);
}
setSide('att');
window.__battle = () => B;
window.__view = () => view;
