// HQ battle, L5 Prototype 1: setup (side, HQ, roster, groups) and the battle screen.
// The simulation lives in src/sim (pure, deterministic); this file is UI only.
import * as H from '@/data/hq';
import { BODIES, FORMS, TOOLS, REAR, ARMOUR, DMG_INFO, strongVs, weakVs, unitStats } from '@/data/units';
import { mk, canvasPath } from '@/shared/draw';
import { drawSoldier } from '@/render/art/soldierArt';
import { drawBlock } from '@/render/art/hqArt';
import { BattleMap, MARGIN } from '@/sim/map';
import { Battle, TICK, ORDER_NAME, ACTIONS, other, SIM_VERSION, isEngineer, SPECIAL_FNS } from '@/sim/battle';
import { newInvasion, endWave, nextWave, BETWEEN } from '@/sim/waves';
import { MAX_UNITS } from '@/sim/roster';
const APP_VERSION = '2.3';
import { attackerAI, defenderAI } from '@/sim/ai';
import { newRoster, rerollType, setCount, total, autoGroups, groupsMatch, aiFill, GROUP_COLOURS } from '@/sim/roster';
import { PRESET_NAMES, PRESETS, autoPlan, planSummary } from '@/sim/plans';
import { BattleView, SIDE_COL, SPECIAL_COL } from '@/render/battleView';
import { openStats } from './statsView.js';

const $ = (id) => document.getElementById(id);
const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
const hex = (n) => '#' + n.toString(16).padStart(6, '0');
const SIDE_NAME = { att: 'Attacker', def: 'Defender' };

/* ================= setup ================= */
const S = { side: 'att', hqSrc: 'ai', hqSeed: 1, hqPers: 'balanced', json: '', bSeed: 1 + Math.floor(Math.random() * 9998), pace: 1 };
let hq = null, map = null, roster = null, groups = [];

function setSide(side) {
  S.side = side;
  document.documentElement.style.setProperty('--side', side === 'att' ? 'var(--att)' : 'var(--def)');
  $('sAtt').setAttribute('aria-pressed', side === 'att');
  $('sDef').setAttribute('aria-pressed', side === 'def');
  $('sideTxt').textContent = side === 'att'
    ? 'You start outside the HQ and see only rooms you have entered. Reach the command room and hold it for 60 s before the 15-minute timer runs out. Up to 15 soldiers in 3 types. Every door is locked: your soldiers breach them (a breaching tool is faster and destroys the door). Once per wave the breach charge blows a door-sized hole in a wall inside the HQ (not the command room walls, not Reinforced ones): a shortcut between two rooms that stays open in later waves.'
    : 'You know your whole base and see attackers through your soldiers, turrets and cameras. Hold out until the timer runs out, or wipe the attackers out. Up to 15 soldiers in 5 types. Your soldiers pass your own locked doors; attackers must breach them. While you hold the generator room and the security office, Lockdown seals any door for 30 s, once a minute.';
  roster = newRoster(side, S.bSeed);
  groups = autoGroups(roster);
  loadHQ();
  renderSetup();
}
const hqCache = new Map();
/** The AI's HQ for a seed and personality (best of 3 builds), built once and copied through its layout. */
function aiHQ(seed, pers) {
  const k = seed + '|' + pers;
  if (!hqCache.has(k)) hqCache.set(k, H.exportLayout(H.aiHQ(seed, pers, 3)));
  return H.importLayout(hqCache.get(k));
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
      hq = aiHQ(S.hqSeed, S.hqPers);
      $('hqMsg').textContent = `${H.PERSONALITIES[S.hqPers].n} AI build for seed ${S.hqSeed}: ${hq.placed.size} blocks. ${H.PERSONALITIES[S.hqPers].note}` + (S.side === 'att' ? ' As the attacker you will only see the outline.' : '');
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
  // special rooms (2026-12-06): outlined and named for both sides
  const special = M.rooms.filter((r) => r.t === 'core' || SPECIAL_FNS.includes(r.fn));
  g.strokeStyle = hex(SPECIAL_COL);
  g.lineWidth = 2.2 / s;
  g.beginPath();
  for (const r of special) {
    const own = new Set(r.cells);
    for (const i of r.cells) {
      const x = i % M.W, y = Math.floor(i / M.W);
      for (let dd = 0; dd < 4; dd++) {
        const j = M.step(i, dd);
        if (j >= 0 && own.has(j)) continue;
        const seg = [[x, y, x + 1, y], [x + 1, y, x + 1, y + 1], [x, y + 1, x + 1, y + 1], [x, y, x, y + 1]][dd];
        g.moveTo(seg[0] * 24, seg[1] * 24); g.lineTo(seg[2] * 24, seg[3] * 24);
      }
    }
  }
  g.stroke();
  g.restore();
  g.font = '600 12px Inter, sans-serif';
  g.textAlign = 'center';
  for (const r of special) {
    const [x, y] = P(r.cx, r.cy);
    g.lineWidth = 3; g.strokeStyle = '#000'; g.strokeText(r.name, x, y + 4);
    g.fillStyle = hex(SPECIAL_COL); g.fillText(r.name, x, y + 4);
  }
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
  return `<div class="d">${esc(BODIES[lo.body].n)}${BODIES[lo.body].dr ? ` (takes ${Math.round((1 - BODIES[lo.body].dr) * 100)} % less damage)` : ''}${lo.body === 'engineer' ? ' (hidden cameras, Scan, faster tools)' : ''} · ${esc(ARMOUR[lo.armour].n)} (stops ${esc(DMG_INFO[strongVs(lo.armour)].n)}, weak to ${esc(DMG_INFO[weakVs(lo.armour)].n)})<br>${handTxt(lo.R)}${L ? ' · ' + L : ''} · ${esc(REAR[lo.rear].n)}<br>HP ${st.hp} · speed ${st.speed} · ${st.bestDps} DPS at ${st.bestRange} cells<br>Auto plan: ${esc(autoPlan(lo).name.replace('Auto: ', ''))}</div>`;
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
$('hqPers').innerHTML = Object.entries(H.PERSONALITIES).map(([k, P]) => `<option value="${k}" title="${esc(P.note)}">${esc(P.n)}</option>`).join('');
$('hqPers').onchange = (e) => { S.hqPers = e.target.value; loadHQ(); renderSetup(); };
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

let inv = null;
async function startBattle(reuse) {
  const enemy = other(S.side);
  let setup = reuse;
  closeRadial(); endPick(); endAbility();
  if (!setup) {
    const er = newRoster(enemy, S.bSeed + 1);
    aiFill(er);
    const mine = { roster: JSON.parse(JSON.stringify(roster)), groups: JSON.parse(JSON.stringify(groups)) };
    const theirs = { roster: er, groups: autoGroups(er) };
    setup = { hq: S.hqSrc === 'json' ? H.importLayout(JSON.parse(S.json)) : aiHQ(S.hqSeed, S.hqPers), seed: S.bSeed, pace: S.pace, att: S.side === 'att' ? mine : theirs, def: S.side === 'def' ? mine : theirs };
    lastSetup = { side: S.side, hqSrc: S.hqSrc, json: S.json, hqSeed: S.hqSeed, hqPers: S.hqPers, bSeed: S.bSeed, pace: S.pace, roster: JSON.stringify(roster), groups: JSON.stringify(groups) };
    inv = newInvasion(setup);
  }
  ended = false;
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
  document.documentElement.style.setProperty('--enemy', S.side === 'att' ? 'var(--def)' : 'var(--att)');
  $('bSide').textContent = SIDE_NAME[S.side];
  if (view) { view.app.destroy(true, { children: true }); }
  view = new BattleView(B, S.side);
  await view.init($('stage'));
  view.names = $('names').checked;
  view.glow = $('glow').checked;
  view.why = $('why').checked;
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
  renderTop();
  if (!replay) showAbilityTip();
}

function frame(now) {
  raf = requestAnimationFrame(frame);
  const dt = Math.min(0.25, (now - lastT) / 1000);
  lastT = now;
  if (!B.outcome && !(replay && B.tickN >= replay.endTick)) {
    acc += dt * speed;
    let n = 0;
    while (acc >= TICK && n++ < 20 && !(replay && B.tickN >= replay.endTick)) { view.snapshot(); B.step(); acc -= TICK; }
  }
  // also when the battle ended outside this loop (a console or test stepping it)
  if (B.outcome && !replay && !ended) showEnd();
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
$('why').onchange = (e) => { if (view) view.why = e.target.checked; };
$('quit').onclick = () => { hideAbilityTip(); cancelAnimationFrame(raf); $('battle').hidden = true; $('setup').hidden = false; renderSetup(); };

function fmt(t) { const s = Math.max(0, Math.ceil(t)); return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`; }
function renderTop() {
  const dev = B.deviceAlive();
  $('timer').textContent = fmt(B.timeLeft) + (dev ? ' ⏸' : '');
  $('wave').textContent = 'Wave ' + B.wave;
  const st = [];
  if (dev) st.push(['a', 'Timer stopped: anti-warp device']);
  if (B.map.keySide === 'att') st.push(['a', 'Defences reprogrammed']);
  if (B.lifeSupportDown) st.push(['a', 'Life support wrecked']);
  if (!B.power) st.push(['', 'Blackout']);
  const html = st.map(([c, t]) => `<span class="${c}">${esc(t)}</span>`).join('');
  if ($('hqst').innerHTML !== html) $('hqst').innerHTML = html;
  const show = S.side === 'def' || B.discovered[B.map.coreRoom] || B.capture > 0;
  $('capBar').style.width = (show ? B.capture * 100 : 0) + '%';
  $('capTxt').textContent = show ? Math.round(B.capture * 100) + ' %' : 'not found yet';
  renderAbility();
}

const STATE_TXT = { idle: 'idle', moving: 'moving', fighting: 'fighting', channelling: 'working', holding: 'holding', done: 'done', blocked: 'blocked' };
function orderText(g, o) {
  if (!o) return 'no order';
  let t = ORDER_NAME[o.kind];
  if (o.kind === 'action') t = ACTIONS[o.action].n;
  if (o.kind === 'breach') return t + ' (' + doorName(o.door) + ')';
  if (o.kind === 'setup') return `Set up in ${roomName(o.room)} against ${o.from < 0 ? 'the entrance' : roomName(o.from)}`;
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
      html += `<p class="mute" style="font-size:12.5px">In this prototype the actions that work are: ${Object.values(ACTIONS).map((a) => a.n).join(', ')}. Drop a group\'s icon on the room it is in for the action circle.</p>`;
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
    } else html = '<p class="mute" style="font-size:13.5px"><b>Drag a group\'s icon</b> to the room it should go to (an undiscovered room = discover it; a room with enemies = clear it), onto an enemy to attack, or outside the HQ to retreat through the nearest entrance. Hold Shift while dropping to queue. <b>Drop a group\'s icon on its own room</b> for the action circle: <b>Set up…</b> (then click the neighbouring room enemies will come from: better aim and the first shot at enemies from there, worse aim at anything from elsewhere), Hold, and the room\'s special actions (cameras; for attackers Reprogram defences, Destroy life support, Install anti-warp). Drop another group on a <b>Setting up against</b> tag to set it up the same way. Minor room actions (flip tables…) are done automatically when needed, or are on the circle for groups set to manual. Attackers must breach every door: <b>drop the group\'s icon on the door itself</b> to force it (Push also breaches on its own). Anyone can breach; a breaching tool is faster and destroys the door; forced doors can be relocked from the security office. Damage labels show the shooter\'s group colour, the damage, and how well it went through the armour (×1.3 green = strong, ×0.7 red = resisted).</p>';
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

let ended = false;
/** End of a wave (2026-12-06): either the invasion goes on with the next wave, or it is decided. */
function showEnd() {
  hideAbilityTip();
  closeRadial(); endPick();
  if (!ended) { ended = true; endWave(inv, B); }
  const o = B.outcome;
  const over = !!inv.winner;
  const win = over ? inv.winner === S.side : (o === 'repelled') === (S.side === 'def');
  const lost = (side) => B.units.filter((u) => u.side === side && u.kind === 'soldier' && !u.alive).length;
  const defLeft = B.units.filter((u) => u.side === 'def' && u.kind === 'soldier' && u.alive).length;
  const r = B.result();
  let title, sub;
  if (over && inv.winner === 'att') { title = 'Planet captured'; sub = o === 'captured' ? `The attackers hold the command room after ${inv.wave} wave${inv.wave > 1 ? 's' : ''}.` : 'No defenders are left: the HQ falls.'; }
  else if (over) { title = 'Invasion defeated'; sub = o === 'timer_expired' || B.timeLeft - BETWEEN <= 0 ? 'The global timer ran out: defender reinforcements arrive.' : 'The attackers have no soldiers left to send.'; }
  else { title = `Wave ${inv.wave} repelled`; sub = `No attackers are left inside. The HQ keeps its damage: ${defLeft} defender${defLeft === 1 ? '' : 's'} left, ${B.lifeSupportDown ? 'and with life support wrecked the wounded stay wounded.' : 'the wounded recover before the next wave.'}`; }
  const left = inv.pool.reduce((a, b) => a + b, 0);
  const hist = inv.history.map((h) => `<div>Wave ${h.wave}: ${h.outcome === 'repelled' ? 'repelled' : h.outcome === 'captured' ? 'captured the command room' : 'timer ran out'} in ${fmt(h.seconds)} · attackers lost ${h.attLost} of ${h.attSent}${h.attRetreated ? `, ${h.attRetreated} retreated` : ''} · defenders lost ${h.defLost}</div>`).join('');
  const next = over ? '' : `<p class="mute" style="font-size:13.5px">Next wave: the attackers send up to ${inv.plan.flat().reduce((a, b) => a + b, 0)} more (${left} left in reserve, retreated soldiers included). ${BETWEEN} s of the global timer pass; ${fmt(Math.max(0, B.timeLeft - BETWEEN))} will be left.</p>`;
  $('endBox').innerHTML = `<h2 style="color:${win ? 'var(--side)' : 'var(--w)'}">${over ? (win ? 'Victory' : 'Defeat') + ': ' : ''}${esc(title)}</h2><p class="mute">${esc(sub)}</p><p>This wave: ${fmt(r.elapsed)} · attackers lost ${lost('att')}, retreated ${r.retreated.length} · defenders lost ${lost('def')}</p><div class="waves">${hist}</div>${next}<div class="row">${over ? '' : '<button class="btn go" id="nextW">Next wave</button>'}<button class="btn" id="statsB">Battle stats</button><button class="btn ${over ? 'go' : ''}" id="replay">Watch replay</button><button class="btn" id="again">Restart invasion</button><button class="btn" id="back">Back to setup</button><button class="btn" id="look">Look at the map</button></div>`;
  $('end').style.display = 'flex';
  if (!over) $('nextW').onclick = () => {
    // colours picked during the battle carry over
    const mineSpec = curSetup[S.side].groups;
    B.groups.filter((g) => g.side === S.side).forEach((g, i) => { if (mineSpec[i]) mineSpec[i].color = g.color; });
    startBattle(nextWave(inv, curSetup, B));
  };
  $('again').onclick = () => rematch();
  $('statsB').onclick = () => openStats({ history: inv.history, side: S.side, onClose: () => $('statsB')?.focus() });
  $('replay').onclick = () => startReplay();
  $('back').onclick = () => $('quit').click();
  $('look').onclick = () => ($('end').style.display = 'none');
}
/* ---------- replay (v1.5): the battle is deterministic, so the order log replays it exactly ---------- */
function startReplay() {
  hideAbilityTip();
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
  marksSig = ''; groupsSig = ''; logN = -1; tagSig = '';
  $('marks').innerHTML = '';
  $('stags').innerHTML = '';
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
  Object.assign(S, { side: lastSetup.side, hqSrc: lastSetup.hqSrc, json: lastSetup.json, hqSeed: lastSetup.hqSeed, hqPers: lastSetup.hqPers ?? 'balanced', bSeed: lastSetup.bSeed, pace: lastSetup.pace });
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
    if (e.target.closest('.tok') || e.target.closest('.radial') || e.target.closest('.stag') || e.target.closest('.etag') || e.target.closest('.end')) return;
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
  const nm = (r) => (r < 0 ? 'outside' : S.side === 'def' || B.located(r) ? B.map.rooms[r].name : 'unknown room');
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
const SPECIAL_TXT = {
  core: 'hold it for 60 s to take the HQ',
  generator: 'power; attackers can install anti-warp here; Lockdown needs it in defender hands',
  security: 'attackers can reprogram the defences here; Lockdown needs it in defender hands',
  lifesupport: 'attackers can wreck it so wounded defenders stop recovering between waves',
};
function hover(e) {
  if (ab) { abilityHover(e); return; }
  const h = pickAt(e);
  view.hoverRoom = pick ? (pick.nbrs.includes(h.room) ? h.room : -1) : h.room;
  if (pick) {
    const tip = $('tip');
    if (pick.nbrs.includes(h.room)) { tip.innerHTML = `Set up against <b>${esc(roomName(h.room))}</b>`; tip.style.display = 'block'; tip.style.left = h.sx + 14 + 'px'; tip.style.top = h.sy + 14 + 'px'; }
    else tip.style.display = 'none';
    return;
  }
  const tip = $('tip');
  let html = '';
  if (h.unit) {
    const u = h.unit;
    const mine = u.side === S.side;
    const g = B.groups[u.group];
    html = `<b style="color:${mine && g ? g.color : hex(SIDE_COL[u.side])}">${mine && g ? esc(g.name) : u.kind === 'soldier' ? 'Enemy soldier' : esc(u.name)}</b> · ${Math.ceil(u.hp)} HP${u.kind === 'soldier' ? `<br>${esc(BODIES[u.lo.body].n)} · ${esc(ARMOUR[u.lo.armour].n)}<br>${handTxt(u.lo.R)}${u.lo.L.kind !== 'both' ? ' · ' + handTxt(u.lo.L) : ''}` : ''}`;
  } else if (h.room >= 0) {
    const r = B.map.rooms[h.room];
    const special = B.isSpecial(r.idx) ? `<br><span style="color:${hex(SPECIAL_COL)}">Special room: ${esc(SPECIAL_TXT[r.t === 'core' ? 'core' : r.fn] ?? '')}</span>` : '';
    html = S.side === 'def' || B.discovered[r.idx] ? `<b>${esc(r.name)}</b>${r.mods.length ? ' · ' + r.mods.map((m) => esc(H.MODS[m].n)).join(', ') : ''}${special}` : B.isSpecial(r.idx) ? `<b>${esc(r.name)}</b> · not entered yet${special}` : '<b>Undiscovered room</b>';
  }
  if (!html) { tip.style.display = 'none'; return; }
  tip.innerHTML = html;
  tip.style.display = 'block';
  const W = $('stage').clientWidth;
  tip.style.left = Math.min(h.sx + 14, W - 300) + 'px';
  tip.style.top = h.sy + 14 + 'px';
}
function click(e) {
  if (ab) { abilityClick(e); return; }
  const h = pickAt(e);
  if (pick) {
    if (pick.nbrs.includes(h.room)) { B.issue(pick.gid, { kind: 'setup', room: pick.room, from: h.room }, pick.shift); renderGroups(true); }
    endPick();
    return;
  }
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
    host.innerHTML = mine.map((g) => `<div class="tok ${g.id === view.selected ? 'sel' : ''}" data-g="${g.id}" style="--gc:${g.color}" role="button" tabindex="0" aria-label="${esc(g.name)}: drag to a room to move, or onto its own room for actions"><span class="nm">${esc(shortName(g))}</span><span class="ct"></span></div>`).join('') + '<div class="droptip" id="droptip"></div>';
  }
  for (const el of host.querySelectorAll('.tok')) {
    const g = B.groups[+el.dataset.g];
    const m = B.members(g);
    const ct = el.querySelector('.ct');
    const busy = m.some((u) => u.channel && u.channel.kind !== 'heal');
    const txt = `${m.length}${g.state === 'fighting' ? ' ✦' : busy ? ' ⋯' : g.pending ? ' ·' : ''}`;
    if (ct.textContent !== txt) ct.textContent = txt;
  }
  renderTags();
  renderScanTags();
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
  // set-up tags sit between the room's centre and the watched door
  for (const el of $('stags').children) {
    const room = +el.dataset.room, from = +el.dataset.from, k = +el.dataset.k;
    const R = B.map.rooms[room];
    if (!R) continue;
    const doors = B.setupDoors(room, from);
    let x = R.cx, y = R.cy;
    if (doors.length) { const D = B.map.doors[doors[0]]; const mx = (D.p0[0] + D.p1[0]) / 2, my = (D.p0[1] + D.p1[1]) / 2; x += (mx - x) * 0.45; y += (my - y) * 0.45; }
    el.style.transform = `translate(${(v.x + x * C).toFixed(1)}px,${(v.y + y * C + k * 22).toFixed(1)}px) translate(-50%,-50%)`;
  }
  for (const el of $('etags').children) {
    const R = B.map.rooms[+el.dataset.room];
    if (!R) continue;
    el.style.transform = `translate(${(v.x + R.cx * C).toFixed(1)}px,${(v.y + R.cy * C - 30 + +el.dataset.k * 22).toFixed(1)}px) translate(-50%,-50%)`;
  }
  if (radial) placeRadial();
}
/** What dropping a group's icon at this point would order. */
function dropOrder(g, e) {
  const h = pickAt(e);
  const M = B.map;
  // a "Setting up against" tag: join that set-up (2026-12-06)
  const tag = document.elementsFromPoint(e.clientX, e.clientY).find((el) => el.classList?.contains('stag'));
  if (tag) { const room = +tag.dataset.room, from = +tag.dataset.from; return { o: { kind: 'setup', room, from }, txt: `Set up the same way: in ${roomName(room)} against ${from < 0 ? 'the entrance' : roomName(from)}`, tag }; }
  // an enemy group tag from a scan (2026-12-06): attack that group
  const et = document.elementsFromPoint(e.clientX, e.clientY).find((el) => el.classList?.contains('etag'));
  if (et) return { o: { kind: 'attack', group: +et.dataset.g }, txt: `Attack the enemy group scanned in ${roomName(+et.dataset.room)}`, tag: et };
  if (h.unit && h.unit.side !== S.side && h.unit.group >= 0) return { o: { kind: 'attack', group: h.unit.group }, txt: 'Attack this enemy group' };
  const door = doorAt(h.p);
  if (door >= 0) return { o: { kind: 'breach', door }, txt: 'Breach this door (' + doorName(door) + ')', door };
  if (h.room >= 0) {
    const r = h.room;
    // its own room: the action circle (set up, hold, cameras, room actions)
    if (r === B.groupRoom(g)) return { radial: r, txt: 'Actions in ' + roomName(r) + ': set up, hold, room actions' };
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
    tip.textContent = d ? d.txt + (e.shiftKey && !d.radial ? ' (queued)' : '') : (S.side === 'att' ? 'Drop on a room, a door to breach it, an enemy, or outside to retreat' : 'Drop on a room, an enemy, or outside');
    document.querySelectorAll('.stag,.etag').forEach((el) => el.classList.toggle('hot', !!d && d.tag === el));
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
    document.querySelectorAll('.stag.hot,.etag.hot').forEach((el) => el.classList.remove('hot'));
    if (o && o.radial !== undefined) { const { sx, sy } = local(e); openRadial(g, o.radial, sx, sy); }
    else if (o) { B.issue(g.id, o.o, e.shiftKey); renderGroups(true); }
    placeMarks();
  };
  host.addEventListener('pointerup', end);
  host.addEventListener('pointercancel', end);
}

/* ---------- action circle (2026-12-06): drop a group's icon on its own room ----------
   Buttons spread evenly round a circle, symmetric about the vertical axis whatever their number:
   an odd count puts one at the top, an even count pairs them left and right. */
let radial = null, pick = null;
const roomName = (r) => (r < 0 ? 'outside' : S.side === 'def' || B.located(r) ? B.map.rooms[r].name : 'unknown room');
function setupNbrs(g, room) {
  const R = B.map.rooms[room];
  return R.nbrs.filter((n) => B.setupDoors(room, n).length && (S.side === 'def' || B.knownShape[n]));
}
function radialItems(g, room) {
  const R = B.map.rooms[room];
  const items = [{ label: 'Hold here', title: 'Stay in this room', run: (q) => B.issue(g.id, { kind: 'hold', room }, q) }];
  if (setupNbrs(g, room).length) items.push({ label: 'Set up…', title: 'Expect enemies from a neighbouring room: pick it next. Better aim and the first shot at enemies from there, worse aim at enemies from anywhere else.', run: (q) => startPick(g, room, q) });
  if (R.gate >= 0) items.push({ label: 'Set up: entrance', title: 'Expect enemies through this room\'s entrance', run: (q) => B.issue(g.id, { kind: 'setup', room, from: -1 }, q) });
  for (const k of B.actionsFor(g, room)) {
    const A = ACTIONS[k];
    if (!A.manual && g.acts !== 'manual') continue; // minor actions are on the circle only for manual groups
    let label = A.n, title = A.n;
    if (k === 'camera') {
      const eng = B.members(g).some((u) => isEngineer(u.lo));
      label = eng ? 'Hidden camera' : 'Set up camera';
      title = eng ? 'Your engineer hides it: it cannot be destroyed or seen by the attackers, but takes twice as long (12 s)' : 'Shows every enemy in this room until the attackers destroy it (6 s)';
    }
    if (k === 'reprogram') title = 'Repairs every turret and turns it on the defenders, cameras feed you, locks answer to you: the defenders have to force doors, and Lockdown stops working (24 s)';
    if (k === 'scan') title = 'An engineer scans for 8 s, visible to the enemy meanwhile; then enemy groups in the neighbouring rooms show as tags for 20 s. Drop a group on a tag to attack it.';
    if (k === 'antiwarp') title = 'Stops the global timer while the device stands (30 s). Removed when this wave ends.';
    if (k === 'wreck') title = 'Wounded defenders can no longer recover between waves (15 s)';
    if (k === 'restore') title = 'Turrets, cameras and locks answer to the defenders again (12 s)';
    items.push({ label, title, special: !!A.manual, run: (q) => B.issue(g.id, { kind: 'action', room, action: k }, q) });
  }
  return items;
}
function openRadial(g, room, sx, sy) {
  endPick();
  radial = { gid: g.id, room, sx, sy, items: radialItems(g, room) };
  const el = $('radial');
  el.hidden = false;
  el.style.setProperty('--gc', g.color);
  const n = radial.items.length;
  const R = 70 + Math.max(0, n - 6) * 9;
  radial.R = R;
  el.innerHTML = `<div class="ring" style="width:${R * 2}px;height:${R * 2}px"></div><div class="hub">${esc(g.name.length > 16 ? g.name.slice(0, 15) + '…' : g.name)}<small>${esc(roomName(room))} · Esc closes</small></div>` +
    radial.items.map((it, i) => `<button class="it ${it.special ? 'special' : ''}" data-i="${i}" title="${esc(it.title)}">${esc(it.label)}</button>`).join('');
  el.querySelectorAll('.it').forEach((b) => (b.onclick = (e) => { const it = radial.items[+b.dataset.i]; const q = e.shiftKey; closeRadial(); it.run(q); renderGroups(true); }));
  placeRadial();
  el.querySelector('.it')?.focus();
}
function placeRadial() {
  const el = $('radial');
  const st = $('stage');
  const R = radial.R;
  // keep the whole circle on screen
  const cx = Math.min(Math.max(radial.sx, R + 70), st.clientWidth - R - 70);
  const cy = Math.min(Math.max(radial.sy, R + 24), st.clientHeight - R - 24);
  el.querySelector('.ring').style.left = cx + 'px';
  el.querySelector('.ring').style.top = cy + 'px';
  el.querySelector('.hub').style.left = cx + 'px';
  el.querySelector('.hub').style.top = cy + 'px';
  const n = radial.items.length;
  const step = (Math.PI * 2) / n;
  const start = -Math.PI / 2 + (n % 2 === 0 ? step / 2 : 0);
  el.querySelectorAll('.it').forEach((b, i) => {
    const a = start + i * step;
    b.style.left = cx + Math.cos(a) * R + 'px';
    b.style.top = cy + Math.sin(a) * R + 'px';
  });
}
function closeRadial() {
  radial = null;
  const el = $('radial');
  if (el) { el.hidden = true; el.innerHTML = ''; }
}
function startPick(g, room, shift) {
  pick = { gid: g.id, room, nbrs: setupNbrs(g, room), shift };
  view.pickRooms = pick.nbrs;
  const bar = $('pickbar');
  bar.style.setProperty('--gc', g.color);
  bar.innerHTML = `Set up <b>${esc(g.name)}</b> in ${esc(roomName(room))}: click the neighbouring room enemies will come from · Esc cancels`;
  bar.style.display = 'block';
}
function endPick() {
  pick = null;
  if (view) view.pickRooms = [];
  const bar = $('pickbar');
  if (bar) bar.style.display = 'none';
}
addEventListener('keydown', (e) => { if (e.key === 'Escape') { closeRadial(); endPick(); endAbility(); } });
$('stage').addEventListener('pointerdown', (e) => { if (radial && !e.target.closest('.radial')) closeRadial(); }, true);
/** "Setting up against: …" tags, one per room and direction, with the colours of the groups in it. */
let tagSig = '';
function renderTags() {
  const host = $('stags');
  const map = new Map();
  for (const g of B.groups) {
    if (g.side !== S.side || !B.members(g).length) continue;
    const o = g.pending ? g.pending.order : g.order;
    if (!o || o.kind !== 'setup') continue;
    const key = o.room + ':' + (o.from ?? -1);
    if (!map.has(key)) map.set(key, { room: o.room, from: o.from ?? -1, cols: [] });
    map.get(key).cols.push(g.color);
  }
  const perRoom = new Map();
  const tags = [...map.values()].map((t) => { const k = perRoom.get(t.room) ?? 0; perRoom.set(t.room, k + 1); return { ...t, k }; });
  const sig = JSON.stringify(tags);
  if (sig === tagSig) return;
  tagSig = sig;
  host.innerHTML = tags.map((t) => `<div class="stag" data-room="${t.room}" data-from="${t.from}" data-k="${t.k}" title="Drop another group's icon here to set it up the same way">${t.cols.map((c) => `<i style="--c:${c}"></i>`).join('')}Setting up against: ${esc(t.from < 0 ? 'the entrance' : roomName(t.from))}</div>`).join('');
}

/** Enemy group tags from engineer scans (2026-12-06): drop a group on one to attack that group. */
let etagSig = '';
function renderScanTags() {
  const host = $('etags');
  const perRoom = new Map();
  const tags = replay ? [] : [...B.scanTags[S.side]].map(([g, t]) => { const k = perRoom.get(t.room) ?? 0; perRoom.set(t.room, k + 1); return { g, room: t.room, n: t.n, k }; });
  const sig = JSON.stringify(tags);
  if (sig === etagSig) return;
  etagSig = sig;
  host.innerHTML = tags.map((t) => `<div class="etag" data-g="${t.g}" data-room="${t.room}" data-k="${t.k}" title="Scanned enemy group: drop one of your groups here to attack it">◎ Enemy group · ${t.n} soldier${t.n === 1 ? '' : 's'}</div>`).join('');
}

/* ---------- global abilities (2026-12-06): defender Lockdown, attacker breach charge ----------
   The top-bar button starts a pick: a door to seal, or a wall section to blow. Esc cancels. */
let ab = null;
function abilityState() {
  if (S.side === 'def') {
    const st = B.lockdownState();
    if (st.ok) return { ok: true, label: '🔒 Lockdown', title: 'Seal any door for 30 s: it cannot be opened or breached, even if it was open. Once a minute, while you hold the generator room and the security office.' };
    return { ok: false, label: st.wait > 0 ? `🔒 Lockdown ${fmt(st.wait)}` : '🔒 Lockdown', why: st.wait > 0 ? '' : 'Off: ' + st.reason, title: 'Lockdown unavailable: ' + st.reason };
  }
  if (B.chargeUsed) return { ok: false, label: '💥 Breach charge', why: 'Used this wave', title: 'One breach charge per wave' };
  return { ok: true, label: '💥 Breach charge', title: 'Blow a door-sized hole in a wall between two rooms (not outer walls, not the command room, not Reinforced rooms), right where you point: a shortcut that stays open in later waves. One per wave.' };
}
function renderAbility() {
  const btn = $('abil');
  const st = replay ? { ok: false, label: S.side === 'def' ? 'Lockdown' : 'Breach charge', title: 'Not in replays' } : abilityState();
  if (btn.textContent !== st.label) btn.textContent = st.label;
  btn.title = st.title;
  btn.disabled = !st.ok;
  btn.classList.toggle('ready', st.ok && !ab);
  const why = st.why ?? '';
  if ($('abilWhy').textContent !== why) $('abilWhy').textContent = why;
  btn.setAttribute('aria-pressed', String(!!ab));
  if (ab && !st.ok) endAbility();
}
/** A callout under the ability button at the start of a battle, so the ability is noticed (2026-12-11). */
let abilTipT = 0;
function showAbilityTip() {
  hideAbilityTip();
  const btn = $('abil');
  const r = btn.getBoundingClientRect();
  const tip = document.createElement('div');
  tip.className = 'abiltip';
  tip.id = 'abilTip';
  tip.setAttribute('role', 'status');
  tip.innerHTML = S.side === 'def'
    ? '<b>Lockdown</b>: click this, then any door, to seal it for 30 s; nothing can open or breach it. Once a minute, while no attacker is in your generator room or security office.'
    : '<b>Breach charge</b>: click this, then a wall between two rooms, to blow a doorway through it. Once per wave; the hole stays open.';
  tip.style.left = Math.max(8, r.left - 10) + 'px';
  tip.style.top = r.bottom + 10 + 'px';
  tip.onclick = hideAbilityTip;
  document.body.appendChild(tip);
  abilTipT = setTimeout(hideAbilityTip, 12000);
}
function hideAbilityTip() {
  clearTimeout(abilTipT);
  $('abilTip')?.remove();
}
function startAbility() {
  hideAbilityTip();
  if (!abilityState().ok) return;
  if (ab) { endAbility(); return; }
  closeRadial(); endPick();
  ab = { kind: S.side === 'def' ? 'lockdown' : 'charge' };
  view.lockPick = ab.kind === 'lockdown';
  const bar = $('pickbar');
  bar.style.setProperty('--gc', S.side === 'def' ? '#3fe0b0' : '#ff6b57');
  bar.innerHTML = ab.kind === 'lockdown' ? '<b>Lockdown</b>: click a door to seal it for 30 s · Esc cancels' : '<b>Breach charge</b>: point at a wall between two rooms and click to blow it open there (not outer walls, the command room or Reinforced rooms) · Esc cancels';
  bar.style.display = 'block';
  renderAbility();
}
function endAbility() {
  if (!ab) return;
  ab = null;
  if (view) { view.lockPick = false; view.chargePick = null; view.hoverDoor = -1; }
  const bar = $('pickbar');
  if (bar && !pick) bar.style.display = 'none';
  $('tip').style.display = 'none';
  if (B) renderAbility();
}
/** Any door the defenders could seal, near the point. */
function lockDoorAt(p) {
  let best = -1, bd = 0.85;
  for (const D of B.map.doors) {
    if (D.hole || D.state === 'destroyed') continue;
    const [x0, y0] = D.p0, [x1, y1] = D.p1;
    const L2 = (x1 - x0) ** 2 + (y1 - y0) ** 2 || 1;
    const t = Math.max(0, Math.min(1, ((p.x - x0) * (x1 - x0) + (p.y - y0) * (y1 - y0)) / L2));
    const d = Math.hypot(p.x - (x0 + t * (x1 - x0)), p.y - (y0 + t * (y1 - y0)));
    if (d < bd) { bd = d; best = D.idx; }
  }
  return best;
}
/** The wall section nearest the point: the closest wall edge of the cell under it. */
function wallNear(p) {
  const M = B.map;
  const c = M.cellAt(p.x, p.y);
  if (c < 0) return null;
  const fx = p.x - Math.floor(p.x), fy = p.y - Math.floor(p.y);
  const ds = [fy, 1 - fx, 1 - fy, fx];
  const order = [0, 1, 2, 3].sort((a, b) => ds[a] - ds[b]);
  for (const d of order) {
    if (ds[d] > 0.45) break;
    if (M.edge[c * 4 + d] !== 1) continue;
    const j = M.step(c, d);
    const ra = M.room[c], rb = j >= 0 ? M.room[j] : -1;
    if (ra < 0 && rb < 0) continue;
    const outer = ra < 0 || rb < 0;
    // the exact spot (2026-12-11): the 2-cell section centred on the cursor, the cell before or after this one
    const along = d === 0 || d === 2 ? fx : fy;
    const prev = c - (d === 0 || d === 2 ? 1 : M.W);
    const pw = along < 0.5 ? M.wallAt(prev, d) : null;
    const cell = pw && pw.cells[1] === c ? prev : c;
    const w = pw && pw.cells[1] === c ? pw : M.wallAt(c, d);
    if (w) return { cell, dir: d, w, ok: B.canCharge(cell, d), outer };
    return { cell: c, dir: d, w: null, ok: false, outer };
  }
  return null;
}
function abilityHover(e) {
  const h = pickAt(e);
  const tip = $('tip');
  let txt = '';
  if (ab.kind === 'lockdown') {
    const di = lockDoorAt(h.p);
    view.hoverDoor = di;
    if (di >= 0) txt = `Seal <b>${esc(doorName(di))}</b> for 30 s`;
  } else {
    const wn = wallNear(h.p);
    view.chargePick = wn && wn.w ? { cells: wn.w.cells, d: wn.w.d, ok: wn.ok } : null;
    if (wn) {
      const M = B.map, rb = M.step(wn.cell, wn.dir) >= 0 ? M.room[M.step(wn.cell, wn.dir)] : -1;
      const reinf = [M.room[wn.cell], rb].some((r) => r >= 0 && M.rooms[r].mods.includes('reinforced'));
      const coreWall = [M.room[wn.cell], rb].includes(M.coreRoom);
      txt = wn.ok ? 'Blow this wall open' : wn.outer ? 'Outer wall: the charge only opens walls inside the HQ' : coreWall ? 'The command room cannot be breached through a wall' : reinf ? 'Reinforced: a charge cannot breach it' : wn.w ? 'You do not know what is behind this wall yet' : 'Too short, or next to an opening: pick another section';
    }
  }
  if (!txt) { tip.style.display = 'none'; return; }
  tip.innerHTML = txt;
  tip.style.display = 'block';
  tip.style.left = h.sx + 14 + 'px';
  tip.style.top = h.sy + 14 + 'px';
}
function abilityClick(e) {
  const h = pickAt(e);
  let done = false;
  if (ab.kind === 'lockdown') { const di = lockDoorAt(h.p); if (di >= 0) done = B.ability({ kind: 'lockdown', door: di }); }
  else { const wn = wallNear(h.p); if (wn && wn.ok) done = B.ability({ kind: 'charge', cell: wn.cell, dir: wn.dir }); }
  if (done) endAbility();
}
$('abil').onclick = () => startAbility();

// version stamp: app and simulation must match (a stale cache or local checkout can mix them)
{
  const ok = SIM_VERSION === APP_VERSION && MAX_UNITS === 15;
  const p = document.querySelector('#setup header p');
  p.insertAdjacentHTML('beforeend', ` <span class="${ok ? 'mute' : 'warn'}" style="white-space:nowrap">Build ${APP_VERSION} · sim ${SIM_VERSION ?? 'old'}${ok ? '' : ' · out of date: some files are from an older version. Reload without cache, or pull the branch and restart the dev server.'}</span>`);
}
setSide('att');
window.__battle = () => B;
window.__view = () => view;
