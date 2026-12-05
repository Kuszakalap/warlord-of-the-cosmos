// HQ battle, L5 Prototype 1: setup (side, HQ, roster, groups) and the battle screen.
// The simulation lives in src/sim (pure, deterministic); this file is UI only.
import * as H from '@/data/hq';
import { BODIES, FORMS, TOOLS, REAR, ARMOUR, DMG_INFO, strongVs, weakVs, unitStats } from '@/data/units';
import { mk, canvasPath } from '@/shared/draw';
import { drawSoldier } from '@/render/art/soldierArt';
import { drawBlock } from '@/render/art/hqArt';
import { BattleMap } from '@/sim/map';
import { Battle, TICK, ORDER_NAME, ACTIONS, other } from '@/sim/battle';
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
    ? 'You start outside the HQ and see only rooms you have entered. Reach the command room and hold it for 60 s before the 15-minute timer runs out. Up to 40 soldiers in 3 types.'
    : 'You know your whole base and see attackers through your soldiers, turrets and cameras. Hold out until the timer runs out, or wipe the attackers out. Up to 25 soldiers in 5 types.';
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
function drawHQPreview() {
  const cv = $('hqPrev');
  cv.hidden = !hq || S.side !== 'def';
  if (cv.hidden) return;
  const d = devicePixelRatio || 1, w = cv.clientWidth || 560, h = cv.clientHeight || 410;
  cv.width = w * d; cv.height = h * d;
  const g = cv.getContext('2d');
  const s = Math.min(w / (H.RULES.PLOT.w * 24), h / (H.RULES.PLOT.h * 24));
  g.setTransform(d * s, 0, 0, d * s, 0, 0);
  const c = mk(canvasPath(g), SIDE_COL.def, 1, 0.8 / s);
  for (const [id, pl] of hq.placed) drawBlock(c, hq.byId.get(id), pl.rot, { ox: pl.ox, oy: pl.oy });
}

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
  const starts = startOptions();
  $('gHead').innerHTML = `<tr><th>Colour</th><th>Group</th>${roster.types.map((t, i) => `<th title="${esc(t.name)}">Type ${i + 1}</th>`).join('')}<th>Plan</th><th>${S.side === 'att' ? 'Entry' : 'Starts in'}</th><th></th></tr>`;
  $('gBody').innerHTML = groups.map((g, gi) => `<tr><td><input type="color" data-gcol="${gi}" value="${g.color ?? GROUP_COLOURS[gi % GROUP_COLOURS.length]}" aria-label="Group colour"></td><td><input type="text" data-gn="${gi}" value="${esc(g.name)}" aria-label="Group name"></td>${roster.types.map((_, i) => `<td><input type="number" min="0" max="${roster.perTypeMax}" data-gc="${gi}:${i}" value="${g.counts[i] ?? 0}" aria-label="Type ${i + 1} in this group"></td>`).join('')}<td><select data-gp="${gi}" aria-label="Plan"><option value="auto">Auto (from loadout)</option>${PRESET_NAMES.map((p) => `<option ${g.plan === p ? 'selected' : ''}>${esc(p)}</option>`).join('')}</select></td><td><select data-gs="${gi}" aria-label="Start">${starts.map((o) => `<option value="${o.v}" ${g.start === o.v ? 'selected' : ''}>${esc(o.n)}</option>`).join('')}</select></td><td><button class="btn sm" data-gx="${gi}" aria-label="Remove group">✕</button></td></tr>`).join('');
  validate();
  $('enemyTxt').textContent = `The AI ${S.side === 'att' ? 'defends with up to 25 soldiers in 5 types' : 'attacks with up to 40 soldiers in 3 types'}, fills its roster to the maximum and uses the same orders as you. You only learn what they field by seeing them.`;
}
function startOptions() {
  if (!map) return [{ v: -1, n: 'Auto' }];
  if (S.side === 'att') return [{ v: -1, n: 'Auto (spread)' }, ...map.entryRooms.map((r) => ({ v: r, n: `${map.rooms[r].name} (${compass(map.rooms[r])})` }))];
  return [{ v: -1, n: 'Auto (AI suggestion)' }, ...map.rooms.filter((r) => r.t !== 'entry').map((r) => ({ v: r.idx, n: r.name + (r.idx === map.coreRoom ? ' (core)' : '') }))];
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
  if (t.dataset.gs) groups[+t.dataset.gs].start = +t.value;
  validate();
});
$('gBody').addEventListener('click', (e) => { const b = e.target.closest('button[data-gx]'); if (!b) return; groups.splice(+b.dataset.gx, 1); renderSetup(); });
$('gAuto').onclick = () => { groups = autoGroups(roster); renderSetup(); };
$('gAdd').onclick = () => { if (groups.length < 10) groups.push({ name: 'Group ' + (groups.length + 1), counts: roster.types.map(() => 0), plan: 'auto', start: -1, color: GROUP_COLOURS[groups.length % GROUP_COLOURS.length] }); renderSetup(); };
$('start').onclick = () => startBattle();
$('pace').onchange = (e) => { S.pace = +e.target.value; };

/* ================= battle ================= */
let B = null, view = null, speed = 1, acc = 0, lastT = 0, raf = 0, uiT = 0, lastSetup = null, followG = false;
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
  if (!B.outcome) {
    acc += dt * speed;
    let n = 0;
    while (acc >= TICK && n++ < 20) { view.snapshot(); B.step(); acc -= TICK; }
    if (B.outcome) showEnd();
  }
  if (followG) { const g = B.groups[view.selected]; if (g && B.members(g).length) { const c = B.groupCentre(g); const W = view.app.renderer.width / view.app.renderer.resolution, Hh = view.app.renderer.height / view.app.renderer.resolution; view.view.x += (W / 2 - c.x * 24 * view.view.s - view.view.x) * 0.08; view.view.y += (Hh / 2 - c.y * 24 * view.view.s - view.view.y) * 0.08; view.apply(); } }
  view.render(Math.min(1, acc / TICK), now / 1000);
  uiT -= dt;
  if (uiT <= 0) { uiT = 0.2; renderTop(); renderGroups(); renderInspect(); renderLog(); updateMarks(); }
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
  if (o.room !== undefined && o.room >= 0 && !['push', 'defend', 'retreat'].includes(o.kind)) t += ' → ' + B.map.rooms[o.room].name;
  if (o.group !== undefined) { const tg = B.groups[o.group]; t += ' → ' + (tg.side === S.side ? tg.name : 'enemy group'); }
  return t;
}
let groupsSig = '';
function cardStatus(g) {
  const o = g.pending ? g.pending.order : g.order;
  const st = g.pending ? 'order in 1 s' : STATE_TXT[g.state];
  return `<em>${esc(orderText(g, o))}</em> · ${esc(st)}${g.reason && g.state === 'blocked' ? ` (${esc(g.reason)})` : ''}${g.queue.length ? `<br>then ${g.queue.map((q) => esc(orderText(g, q))).join(', then ')}` : ''}`;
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
        ${m.length ? `<div class="acts">${acts.map(([k, n]) => `<button class="btn sm" data-o="${k}" data-g="${g.id}" title="Shift: add to queue">${n}</button>`).join('')}</div>` : ''}</div>`;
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
    } else html = '<p class="mute" style="font-size:13.5px">Click where a group should go: the coloured <b>arrows</b> at the doors move it (dashed = discover, crossed = clear enemies), the coloured <b>buttons</b> in rooms are room actions, <b>↩</b> outside the entrances retreats, <b>⌖</b> next to enemies attacks them. Shift-click queues. Click a group card or a soldier to see its details here.</p>';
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
  $('endBox').innerHTML = `<h2 style="color:${win ? 'var(--side)' : 'var(--w)'}">${win ? 'Victory' : 'Defeat'}: ${esc(title)}</h2><p class="mute">${esc(sub)}</p><p>Time ${fmt(r.elapsed)} · attackers lost ${lost('att')}, retreated ${r.retreated.length} · defenders lost ${lost('def')} · rooms discovered ${r.discoveredRooms}</p><div class="row"><button class="btn go" id="again">Rematch (same setup)</button><button class="btn" id="back">Back to setup</button><button class="btn" id="look">Look at the map</button></div>`;
  $('end').style.display = 'flex';
  $('again').onclick = () => rematch();
  $('back').onclick = () => $('quit').click();
  $('look').onclick = () => ($('end').style.display = 'none');
}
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
    if (e.target.closest('.mk') || e.target.closest('.end')) return;
    if (e.button !== 0) return;
    st.setPointerCapture(e.pointerId);
    drag = { x: e.clientX, y: e.clientY, vx: view.view.x, vy: view.view.y, moved: false };
  });
  st.addEventListener('pointermove', (e) => {
    if (drag && (drag.moved || Math.hypot(e.clientX - drag.x, e.clientY - drag.y) > 5)) {
      drag.moved = true; followG = false;
      view.view.x = drag.vx + e.clientX - drag.x; view.view.y = drag.vy + e.clientY - drag.y; view.apply();
    }
    if (!e.target.closest('.mk')) hover(e);
  });
  st.addEventListener('pointerup', (e) => { const d = drag; drag = null; if (!d || d.moved || e.button !== 0) return; click(e); });
  st.addEventListener('pointerleave', () => { $('tip').style.display = 'none'; view.hoverRoom = -1; });
  st.addEventListener('wheel', (e) => {
    e.preventDefault();
    const r = st.getBoundingClientRect(), sx = e.clientX - r.left, sy = e.clientY - r.top, v = view.view;
    const ns = Math.min(4, Math.max(0.4, v.s * Math.exp(-e.deltaY * 0.0015)));
    v.x = sx - ((sx - v.x) * ns) / v.s; v.y = sy - ((sy - v.y) * ns) / v.s; v.s = ns; view.apply();
  }, { passive: false });
  $('marks').addEventListener('click', (e) => {
    const b = e.target.closest('.mk');
    if (!b || b.disabled) return;
    const m = markByKey.get(b.dataset.k);
    if (!m) return;
    B.issue(m.gid, m.order, e.shiftKey);
    b.classList.add('hit');
    marksSig = '';
    renderGroups(true);
  });
  $('marks').addEventListener('pointerover', (e) => {
    const b = e.target.closest('.mk');
    if (!b) return;
    const m = markByKey.get(b.dataset.k);
    if (m) view.hoverRoom = m.room ?? -1;
  });
}
function local(e) { const r = $('stage').getBoundingClientRect(); return { sx: e.clientX - r.left, sy: e.clientY - r.top }; }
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

/* ---------- order markers: you click where to go, never the group (spec/04 §4.17, user 2026-12-05) ----------
   Arrows in each group's colour at the doors of the room it is in (or heading to): Move / Discover / Clear.
   Room-action buttons in that room and the next ones. Retreat buttons outside each entrance (attackers).
   Attack buttons next to enemy groups you can see. Shift-click queues. */
const ACT_ICON = { flip: '⊓', topple: '✣', patch: '✚', seal: '▣', breach: '⇥', sabotage: '⚡', restart: '⚡', hack: '◉' };
let marksSig = '', markByKey = new Map(), marksT = 0;
function anchorRoom(g) {
  const o = g.pending ? g.pending.order : g.order;
  if (o && o.room !== undefined && o.room >= 0 && ['move', 'clear', 'hold', 'discover', 'action'].includes(o.kind)) return o.room;
  if (o && o.kind === 'defend') return B.map.coreRoom;
  if (o && ['push', 'seize'].includes(o.kind) && !g.pending && g.room >= 0) return g.room;
  return B.groupRoom(g);
}
function canSee(r) { return S.side === 'def' || !!B.knownShape[r]; }
function buildMarks() {
  const M = B.map, out = [];
  const mine = B.groups.filter((g) => g.side === S.side && B.members(g).length);
  const enemySeenIn = new Set([...B.seen[S.side]].map((id) => B.roomOf(B.units[id])));
  const byAnchor = new Map();
  for (const g of mine) {
    const a = anchorRoom(g);
    if (!byAnchor.has(a)) byAnchor.set(a, []);
    byAnchor.get(a).push(g);
  }
  const roomStack = new Map();
  const stackAt = (r) => { const n = roomStack.get(r) ?? 0; roomStack.set(r, n + 1); return n; };
  const arrowTo = (gs, x, y, dx, dy, r, door, gatePrefix) => {
    const n = gs.length;
    gs.forEach((g, k) => {
      const off = (k - (n - 1) / 2) * 28; // screen pixels, so stacks never overlap at any zoom
      const undisc = S.side === 'att' && !B.discovered[r];
      const enemies = enemySeenIn.has(r);
      const kind = undisc ? 'discover' : enemies ? 'clear' : 'move';
      const sealed = door >= 0 && M.doors[door].state === 'sealed' && !B.hasTool(g, 'breacher') && !B.members(g).some((u) => u.weapons.some((w) => w.k === 'heavylauncher'));
      const name = undisc ? 'the undiscovered room' : M.rooms[r].name;
      out.push({
        key: `${gatePrefix}a${g.id}:${r}:${door}`, t: 'arrow', gid: g.id, room: r, kind, sealed,
        x: x - dx * 0.7, y: y - dy * 0.7, ox: -dy * off, oy: dx * off, ang: Math.atan2(dy, dx),
        order: { kind, room: r },
        title: `${g.name}: ${kind === 'discover' ? 'discover' : kind === 'clear' ? 'clear (enemies seen in)' : 'move to'} ${name}${sealed ? ' (sealed door: needs a breaching tool)' : ''}`,
      });
    });
  };
  for (const [a, gs] of byAnchor) {
    if (a === -1) {
      // outside: arrows in through every gate (attackers)
      for (const e of M.entryRooms) {
        const room = M.rooms[e];
        const gx = room.gateOut.reduce((s, c) => s + M.cx(c), 0) / room.gateOut.length;
        const gy = room.gateOut.reduce((s, c) => s + M.cy(c), 0) / room.gateOut.length;
        const ddx = room.cx - gx, ddy = room.cy - gy, L = Math.hypot(ddx, ddy) || 1;
        const ux = Math.abs(ddx) > Math.abs(ddy) ? Math.sign(ddx) : 0, uy = ux ? 0 : Math.sign(ddy);
        void L;
        arrowTo(gs, gx + ux * 0.9, gy + uy * 0.9, ux, uy, e, -1, 'g');
      }
      continue;
    }
    const room = M.rooms[a];
    for (const di of room.doors) {
      const D = M.doors[di];
      const n = D.a === a ? D.b : D.a;
      if (!canSee(n)) continue;
      if (S.side === 'def' && false) continue;
      const sgn = D.a === a ? 1 : -1;
      const ux = H.DX[D.d] * sgn, uy = H.DY[D.d] * sgn;
      const mx = (D.p0[0] + D.p1[0]) / 2, my = (D.p0[1] + D.p1[1]) / 2;
      arrowTo(gs, mx, my, ux, uy, n, di, '');
    }
    // room actions here and next door
    const rooms = [a, ...room.nbrs.filter((r) => canSee(r) && (S.side === 'def' || B.discovered[r]))];
    if (S.side === 'att' && !B.discovered[a]) rooms.shift();
    for (const r of new Set(rooms))
      for (const g of gs)
        for (const k of B.actionsFor(g, r)) {
          const i = stackAt(r);
          const busy = (g.pending?.order ?? g.order)?.action === k;
          out.push({ key: `x${g.id}:${r}:${k}`, t: 'act', gid: g.id, room: r, x: M.rooms[r].cx, y: M.rooms[r].cy - 0.6, ox: 0, oy: i * 27, label: `${ACT_ICON[k] ?? '•'} ${ACTIONS[k].n}`, busy, order: { kind: 'action', room: r, action: k }, title: `${g.name}: ${ACTIONS[k].n} in ${M.rooms[r].name}` });
        }
  }
  // retreat buttons outside each entrance (attackers)
  if (S.side === 'att')
    for (const e of M.entryRooms) {
      const room = M.rooms[e];
      const gx = room.gateOut.reduce((s, c) => s + M.cx(c), 0) / room.gateOut.length;
      const gy = room.gateOut.reduce((s, c) => s + M.cy(c), 0) / room.gateOut.length;
      const ox = gx - room.cx, oy = gy - room.cy, L = Math.hypot(ox, oy) || 1;
      // only for groups that are inside (or already retreating): outside there is nothing to retreat from
      const inside = mine.filter((g) => B.members(g).some((u) => B.roomOf(u) >= 0) || (g.pending?.order ?? g.order)?.kind === 'retreat');
      inside.forEach((g, k) => {
        const along = (k - (inside.length - 1) / 2) * 34;
        out.push({ key: `r${g.id}:${e}`, t: 'retreat', gid: g.id, room: e, x: gx + (ox / L) * 2.2, y: gy + (oy / L) * 2.2, ox: (-oy / L) * along, oy: (ox / L) * along, busy: (g.pending?.order ?? g.order)?.kind === 'retreat' && (g.pending?.order ?? g.order)?.room === e, order: { kind: 'retreat', room: e }, title: `${g.name}: retreat out through ${room.name}` });
      });
    }
  // attack buttons next to enemy groups in sight
  for (const eg of B.visibleGroups(S.side)) {
    const seenUnits = B.members(B.groups[eg]).filter((u) => B.seen[S.side].has(u.id));
    if (!seenUnits.length) continue;
    const cx = seenUnits.reduce((s, u) => s + u.x, 0) / seenUnits.length, cy = Math.min(...seenUnits.map((u) => u.y)) - 1.3;
    const er = B.roomOf(seenUnits[0]);
    // only groups that see this enemy group themselves
    const ids = new Set(seenUnits.map((u) => u.id));
    const near = mine.filter((g) => B.members(g).some((u) => u.vis.some((v) => ids.has(v))));
    near.forEach((g, k) => out.push({ key: `t${g.id}:${eg}`, t: 'attack', gid: g.id, room: er, x: cx, y: cy, ox: (k - (near.length - 1) / 2) * 30, oy: 0, busy: (g.pending?.order ?? g.order)?.group === eg, order: { kind: 'attack', group: eg }, title: `${g.name}: attack this enemy group` }));
  }
  return out;
}
const ARROW_SVG = (c, kind) => `<svg viewBox="-12 -12 24 24" width="24" height="24" aria-hidden="true"><path d="M-8,-6 L4,-6 L4,-10 L11,0 L4,10 L4,6 L-8,6 Z" fill="${kind === 'move' ? c : 'none'}" fill-opacity="${kind === 'move' ? 0.9 : 0}" stroke="${c}" stroke-width="${kind === 'move' ? 1.2 : 2}" ${kind === 'discover' ? 'stroke-dasharray="3 2"' : ''} stroke-linejoin="round"/>${kind === 'clear' ? '<path d="M-4,-3 L2,3 M2,-3 L-4,3" stroke="' + c + '" stroke-width="1.8"/>' : ''}</svg>`;
function updateMarks() {
  const host = $('marks');
  const ms = buildMarks();
  const sig = ms.map((m) => [m.key, m.kind ?? '', m.sealed ? 1 : 0, m.busy ? 1 : 0, B.groups[m.gid].color].join('/')).join('|');
  if (sig !== marksSig) {
    marksSig = sig;
    markByKey = new Map(ms.map((m) => [m.key, m]));
    host.innerHTML = ms.map((m) => {
      const c = B.groups[m.gid].color;
      const common = `class="mk ${m.t} ${m.busy ? 'busy' : ''}" data-k="${esc(m.key)}" title="${esc(m.title)}" aria-label="${esc(m.title)}" style="--gc:${c}"`;
      if (m.t === 'arrow') return `<button ${common} ${m.sealed ? 'disabled' : ''}>${ARROW_SVG(c, m.kind)}</button>`;
      if (m.t === 'retreat') return `<button ${common}>↩</button>`;
      if (m.t === 'attack') return `<button ${common}>⌖</button>`;
      return `<button ${common}>${esc(m.label)}</button>`;
    }).join('');
  } else markByKey = new Map(ms.map((m) => [m.key, m]));
  placeMarks();
}
function placeMarks() {
  const v = view.view, C = 24 * v.s;
  for (const el of $('marks').children) {
    const m = markByKey.get(el.dataset.k);
    if (!m) continue;
    const x = v.x + m.x * C + (m.ox ?? 0), y = v.y + m.y * C + (m.oy ?? 0);
    el.style.transform = `translate(${x.toFixed(1)}px,${y.toFixed(1)}px) translate(-50%,-50%)${m.t === 'arrow' ? ` rotate(${m.ang}rad)` : ''}`;
  }
}

setSide('att');
window.__battle = () => B;
window.__view = () => view;
