/* Post-battle stats screen (2026-12-11). Plain JS over the typed modules, like the rest of the app.
   Reads the WaveStats snapshots kept in the invasion's wave history (src/sim/stats.ts). */
import { mk, canvasPath } from '@/shared/draw';
import { drawSoldier } from '@/render/art/soldierArt';
import { ARMOUR, BODIES } from '@/data/units';
import { blockedOf, modIn, modOut } from '@/sim/stats';

const $ = (id) => document.getElementById(id);
const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]);
const hex = (n) => '#' + n.toString(16).padStart(6, '0');
const r0 = (v) => Math.round(v).toLocaleString('en-US');
const SIDE_NAME = { att: 'Attackers', def: 'Defenders' };
const SUMS = ['dealt', 'ff', 'taken', 'healed', 'healRecv', 'blockArmour', 'blockBody', 'blockRiot', 'blockShield', 'kills', 'finals', 'hits'];

let ctx = null; // { history, side, sideCol, onClose }
let tab = 0; // wave index, or -1 for all waves
const sortBy = {}; // table id → { k, dir }

export function openStats(o) {
  ctx = o;
  tab = o.history.length - 1;
  render();
  $('stats').style.display = 'flex';
  $('stClose').focus();
}
export function closeStats() {
  $('stats').style.display = 'none';
  ctx?.onClose?.();
}

/* ---------- data for the chosen tab ---------- */
function waveData() {
  if (tab >= 0) {
    const w = ctx.history[tab].stats;
    const gname = new Map(w.groups.map((g) => [g.key, g]));
    // number identical soldiers inside a group: "#1", "#2"…
    const seen = new Map();
    const units = w.units.map((u) => {
      const g = gname.get(u.gk);
      const k = `${u.gk}|${u.name}`;
      const n = (seen.get(k) ?? 0) + 1;
      seen.set(k, n);
      return { ...u, group: g?.name ?? '', color: g?.color ?? '#8a96a3', label: u.kind === 'soldier' ? `${u.name} #${n}` : u.name, count: 1, lost: u.fate === 'dead' ? 1 : 0, out: u.fate === 'retreated' ? 1 : 0 };
    });
    const groups = w.groups.map((g) => decorate(g, units.filter((u) => u.gk === g.key)));
    return { units, groups, roomHeal: w.roomHeal };
  }
  // all waves: groups by name, soldiers by group and type (attackers are new soldiers every wave)
  const gm = new Map(), um = new Map();
  const roomHeal = { att: 0, def: 0 };
  ctx.history.forEach((h) => {
    const w = h.stats;
    roomHeal.att += w.roomHeal.att;
    roomHeal.def += w.roomHeal.def;
    const gname = new Map(w.groups.map((g) => [g.key, g]));
    for (const g of w.groups) {
      const k = `${g.side}|${g.name}`;
      const a = gm.get(k);
      if (!a) { gm.set(k, { ...g, key: k, outMix: [...g.outMix], inMix: [...g.inMix] }); continue; }
      for (const f of ['outRaw', 'outArm', 'inRaw', 'inArm', 'anticipated', 'antDmg', 'ambushes', 'ambDmg', 'ambushed']) a[f] += g[f];
      for (let i = 0; i < 3; i++) { a.outMix[i] += g.outMix[i]; a.inMix[i] += g.inMix[i]; }
    }
    // soldiers of one type in one group this wave; defenders carry over between waves (the same soldiers),
    // attackers are sent anew each wave, so defenders count by their largest wave and attackers add up
    const n = new Map();
    for (const u of w.units) {
      const g = gname.get(u.gk);
      const k = `${u.side}|${g?.name ?? ''}|${u.name}`;
      n.set(k, (n.get(k) ?? 0) + 1);
    }
    const counted = new Set();
    for (const u of w.units) {
      const g = gname.get(u.gk);
      const gk = `${u.side}|${g?.name ?? ''}`;
      const k = `${gk}|${u.name}`;
      const lost = u.fate === 'dead' ? 1 : 0, out = u.fate === 'retreated' ? 1 : 0;
      let a = um.get(k);
      if (!a) {
        um.set(k, (a = { ...u, gk, group: g?.name ?? '', color: g?.color ?? '#8a96a3', count: 0, lost: 0, out: 0 }));
        for (const f of SUMS) a[f] = 0;
      }
      for (const f of SUMS) a[f] += u[f];
      a.lost += lost;
      a.out += out;
      if (!counted.has(k)) {
        counted.add(k);
        a.count = u.side === 'def' ? Math.max(a.count, n.get(k)) : a.count + n.get(k);
      }
    }
  });
  const units = [...um.values()].map((u) => ({ ...u, label: u.kind === 'soldier' ? `${u.name} · ${u.count} ${u.side === 'att' ? 'sent' : 'soldier'}${u.count === 1 || u.side === 'att' ? '' : 's'}` : u.name }));
  const groups = [...gm.values()].map((g) => decorate(g, units.filter((u) => u.gk === g.key)));
  return { units, groups, roomHeal };
}
/** Group totals from its soldiers, plus the armour modifiers and set-up counts recorded on the group. */
function decorate(g, us) {
  const sol = us.filter((u) => u.kind === 'soldier');
  const sum = (f) => us.reduce((a, u) => a + f(u), 0);
  return { ...g, sent: sol.reduce((a, u) => a + u.count, 0), lost: sol.reduce((a, u) => a + u.lost, 0), out: sol.reduce((a, u) => a + u.out, 0), dealt: sum((u) => u.dealt), taken: sum((u) => u.taken), healed: sum((u) => u.healed), blocked: sum(blockedOf), kills: sum((u) => u.kills), mOut: modOut(g), mIn: modIn(g) };
}

/* ---------- rendering ---------- */
function render() {
  const H = ctx.history;
  const tabs = H.map((h, i) => `<button class="btn sm" data-tab="${i}" aria-pressed="${tab === i}">Wave ${h.wave}</button>`).join('') + (H.length > 1 ? `<button class="btn sm" data-tab="-1" aria-pressed="${tab === -1}">All waves</button>` : '');
  const d = waveData();
  const mine = ctx.side, theirs = mine === 'att' ? 'def' : 'att';
  const block = (side) => {
    const gs = d.groups.filter((g) => g.side === side && (g.sent > 0 || g.dealt > 0 || g.taken > 0));
    const us = d.units.filter((u) => u.side === side && (u.kind === 'soldier' || u.dealt > 0 || u.taken > 0));
    const rh = side === 'def' && d.roomHeal.def > 0.5 ? `<p class="mute stnote">Med bays and rest healed the defenders for ${r0(d.roomHeal.def)} more (not credited to a soldier).</p>` : '';
    return `<section class="stside"><h3 style="color:${hex(side === 'att' ? 0xff6b57 : 0x3fe0b0)}">${side === mine ? 'Your side' : 'Enemy'}: ${SIDE_NAME[side]}</h3>
      <h4>Groups</h4><div class="stscroll">${groupTable(gs, `g-${side}`)}</div>
      <h4>Soldiers</h4><div class="stscroll">${unitTable(us, `u-${side}`)}</div>${rh}</section>`;
  };
  $('stBox').innerHTML = `<header class="sthead"><h2>Battle stats</h2><div class="sttabs" role="group" aria-label="Wave">${tabs}</div><button class="btn sm" id="stClose">Close</button></header>
    ${block(mine)}${block(theirs)}
    <details class="stlegend"><summary>What the numbers mean</summary>
      <p><b>Damage</b>: health enemies actually lost (overkill not counted); hover for hits and friendly fire. <b>Taken</b>: health lost. <b>Healing</b>: health restored with a medkit, med pack or Patch up; hover for healing received. <b>Blocked</b>: damage stopped on the soldier by armour that resists the hit, a heavy body, a riot shield, plus everything its shield generator soaked up on allies; hover for the split. <b>Kills</b>: enemy soldiers it damaged in the 10 s before they fell; the small number is final blows.</p>
      <p><b>Armour, dealt / received</b>: how much the armour matchups changed the damage of the group's hits on soldiers (+20 % = its damage types hit weak armour), and of the hits it took. The bar splits the hits: green = the armour was weak to it, grey = neutral, red = the armour resisted.</p>
      <p><b>Anticipated</b>: times the group, set up and ready, hurt an enemy group coming from the direction it watched, with the damage done that way. <b>Ambushes</b>: times it hurt an enemy group that was set up facing another way. <b>Ambushed</b>: times that happened to this group. A new engagement starts after 10 s without such a hit.</p>
    </details>`;
  $('stBox').querySelectorAll('[data-tab]').forEach((b) => (b.onclick = () => { tab = +b.dataset.tab; render(); }));
  $('stBox').querySelectorAll('th[data-k]').forEach((th) => (th.onclick = () => {
    const id = th.closest('table').dataset.id, k = th.dataset.k;
    const cur = sortBy[id];
    sortBy[id] = { k, dir: cur && cur.k === k ? -cur.dir : -1 };
    render();
  }));
  $('stClose').onclick = () => closeStats();
  $('stBox').querySelectorAll('canvas[data-lo]').forEach((cv) => icon(cv, JSON.parse(cv.dataset.lo), +cv.dataset.col));
}
function sorted(rows, id, def) {
  const s = sortBy[id] ?? { k: def, dir: -1 };
  return rows.slice().sort((a, b) => (typeof a[s.k] === 'string' ? s.dir * -a[s.k].localeCompare(b[s.k]) : s.dir * (a[s.k] - b[s.k])) || a.label?.localeCompare?.(b.label) || 0);
}
function th(id, k, txt, title, num = true) {
  const s = sortBy[id];
  const arrow = s && s.k === k ? (s.dir < 0 ? ' ▾' : ' ▴') : '';
  return `<th data-k="${k}" class="${num ? 'n' : ''}" title="${esc(title)}" aria-sort="${s && s.k === k ? (s.dir < 0 ? 'descending' : 'ascending') : 'none'}">${txt}${arrow}</th>`;
}
/** A number with a faint bar showing its share of the column's largest value. */
function bar(v, max, col, title = '') {
  const f = max > 0 ? Math.min(1, v / max) : 0;
  return `<td class="n bar" style="--f:${f.toFixed(3)};--c:${col}"${title ? ` title="${esc(title)}"` : ''}>${r0(v)}</td>`;
}
function pct(m, goodUp) {
  const p = Math.round((m - 1) * 100);
  const good = goodUp ? p > 0 : p < 0;
  return `<span style="color:${p === 0 ? 'var(--mute)' : good ? '#6fe29a' : '#ff8a7a'}">${p > 0 ? '+' : ''}${p} %</span>`;
}
function mixBar(mix) {
  const n = mix[0] + mix[1] + mix[2];
  if (!n) return '<span class="mute">no hits</span>';
  const w = (k) => ((mix[k] / n) * 100).toFixed(1);
  return `<span class="mix" title="${mix[0]} hits on weak armour · ${mix[1]} neutral · ${mix[2]} resisted"><i style="width:${w(0)}%;background:#4cc97f"></i><i style="width:${w(1)}%;background:#5c6b72"></i><i style="width:${w(2)}%;background:#e0604f"></i></span>`;
}
function groupTable(gs, id) {
  if (!gs.length) return '<p class="mute">No groups.</p>';
  const max = (f) => Math.max(...gs.map((g) => g[f]));
  const rows = sorted(gs, id, 'dealt').map((g) => `<tr>
    <td class="nm"><span class="sw" style="background:${esc(g.color)}"></span>${esc(g.name)}</td>
    <td class="n">${g.sent ? `${g.lost} / ${g.sent} lost${g.out ? `, ${g.out} out` : ''}` : '–'}</td>
    ${bar(g.dealt, max('dealt'), '#ff9b5a')}${bar(g.taken, max('taken'), '#c96b6b')}${bar(g.healed, max('healed'), '#6fe29a')}${bar(g.blocked, max('blocked'), '#7ab8ff')}
    <td class="n arm">${pct(g.mOut, true)} ${mixBar(g.outMix)}</td>
    <td class="n arm">${pct(g.mIn, false)} ${mixBar(g.inMix)}</td>
    <td class="n" title="${r0(g.antDmg)} damage dealt from set-ups facing the right way">${g.anticipated ? `<b>${g.anticipated}</b> <span class="mute">· ${r0(g.antDmg)}</span>` : '<span class="mute">0</span>'}</td>
    <td class="n" title="${r0(g.ambDmg)} damage dealt to enemies set up facing elsewhere">${g.ambushes ? `<b>${g.ambushes}</b> <span class="mute">· ${r0(g.ambDmg)}</span>` : '<span class="mute">0</span>'}</td>
    <td class="n">${g.ambushed ? `<b style="color:#ff8a7a">${g.ambushed}</b>` : '<span class="mute">0</span>'}</td></tr>`).join('');
  return `<table class="st" data-id="${id}"><thead><tr>${th(id, 'name', 'Group', 'Sort by name', false)}${th(id, 'lost', 'Soldiers', 'Lost of sent; out = retreated')}${th(id, 'dealt', 'Damage', 'Health enemies lost to the group')}${th(id, 'taken', 'Taken', 'Health the group lost')}${th(id, 'healed', 'Healing', 'Health the group restored')}${th(id, 'blocked', 'Blocked', 'Damage stopped by armour, heavy bodies, riot shields and shields')}${th(id, 'mOut', 'Armour, dealt', 'How the armour matchups changed the damage of its hits on soldiers')}${th(id, 'mIn', 'Armour, received', 'How the armour matchups changed the damage of the hits it took')}${th(id, 'anticipated', 'Anticipated', 'Engagements won from a set-up facing the right way')}${th(id, 'ambushes', 'Ambushes', 'Engagements where it hurt an enemy set up facing elsewhere')}${th(id, 'ambushed', 'Ambushed', 'Times it was hit while set up facing elsewhere')}</tr></thead><tbody>${rows}</tbody></table>`;
}
function unitTable(us, id) {
  if (!us.length) return '<p class="mute">No soldiers.</p>';
  const rows0 = us.map((u) => ({ ...u, blocked: blockedOf(u) }));
  const max = (f) => Math.max(...rows0.map((u) => u[f]));
  const sideCol = us[0].side === 'att' ? 0xff6b57 : 0x3fe0b0;
  const rows = sorted(rows0, id, 'dealt').map((u) => {
    const fate = tab < 0 && u.kind === 'soldier' ? (u.lost ? `<span class="down">${u.lost} lost</span>` : 'none lost') : u.fate === 'dead' ? '<span class="down">Down</span>' : u.fate === 'retreated' ? 'Retreated' : u.kind === 'soldier' ? 'Alive' : u.fate === 'dead' ? 'Destroyed' : '–';
    const grp = u.group && u.group !== u.name ? `${esc(u.group)} · ` : '';
    const sub = u.kind === 'soldier' && u.lo ? `<span class="sw" style="background:${esc(u.color)}"></span>${grp}${esc(BODIES[u.lo.body].n)}, ${esc(ARMOUR[u.lo.armour].n)}` : esc(u.group);
    const ic = u.kind === 'soldier' && u.lo ? `<canvas width="40" height="40" data-lo="${esc(JSON.stringify(u.lo))}" data-col="${sideCol}" aria-hidden="true"></canvas>` : '<span class="noic"></span>';
    const blockT = `Armour ${r0(u.blockArmour)} · heavy body ${r0(u.blockBody)} · riot shield ${r0(u.blockRiot)} · shield generator ${r0(u.blockShield)}`;
    const dmgT = `${u.hits} hits${u.ff > 0.5 ? ` · friendly fire ${r0(u.ff)}` : ''}`;
    return `<tr><td class="nm"><div class="who">${ic}<div><b>${esc(u.label)}</b><small>${sub}</small></div></div></td><td>${fate}</td>
      ${bar(u.dealt, max('dealt'), '#ff9b5a', dmgT)}${bar(u.taken, max('taken'), '#c96b6b')}${bar(u.healed, max('healed'), '#6fe29a', `Healing received ${r0(u.healRecv)}`)}${bar(u.blocked, max('blocked'), '#7ab8ff', blockT)}
      <td class="n">${u.kills ? `<b>${u.kills}</b>` : '<span class="mute">0</span>'}${u.finals ? ` <small class="mute" title="final blows">(${u.finals})</small>` : ''}</td></tr>`;
  }).join('');
  return `<table class="st" data-id="${id}"><thead><tr>${th(id, 'label', 'Soldier', 'Sort by name', false)}${th(id, 'lost', 'Status', 'Alive, down or retreated')}${th(id, 'dealt', 'Damage', 'Health enemies lost to it')}${th(id, 'taken', 'Taken', 'Health it lost')}${th(id, 'healed', 'Healing', 'Health it restored to others or itself')}${th(id, 'blocked', 'Blocked', 'Damage stopped by its armour, heavy body, riot shield and its shield generator')}${th(id, 'kills', 'Kills', 'Enemy soldiers it hurt in the 10 s before they fell (final blows)')}</tr></thead><tbody>${rows}</tbody></table>`;
}
function icon(cv, lo, col) {
  const d = devicePixelRatio || 1, w = 40;
  cv.width = w * d; cv.height = w * d;
  cv.style.width = cv.style.height = w + 'px';
  const g = cv.getContext('2d');
  g.setTransform(d, 0, 0, d, 0, 0);
  const sc = 0.62;
  g.translate(w / 2, w / 2 + 4);
  g.scale(sc, sc);
  drawSoldier(mk(canvasPath(g), col, 1, 1 / sc), lo, undefined, true);
}
addEventListener('keydown', (e) => { if (e.key === 'Escape' && $('stats')?.style.display === 'flex') closeStats(); });
