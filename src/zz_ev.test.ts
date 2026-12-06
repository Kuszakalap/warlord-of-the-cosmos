import { it } from 'vitest';
import { aiHQ } from '@/data/hq';
import { Battle } from '@/sim/battle';
import { attackerAI, defenderAI } from '@/sim/ai';
import { aiFill, autoGroups, newRoster } from '@/sim/roster';
it('ev', () => {
  const seed = +(process.env.SEED ?? 5);
  const att = newRoster('att', seed); const def = newRoster('def', seed); aiFill(att); aiFill(def);
  const b = new Battle({ hq: aiHQ(seed), seed, att: { roster: att, groups: autoGroups(att) }, def: { roster: def, groups: autoGroups(def) } });
  b.ai.att = attackerAI(); b.ai.def = defenderAI();
  const kills: string[] = [];
  const orig = b.damage.bind(b);
  b.damage = (e, a, t, src, dot) => { const was = e.alive; orig(e, a, t, src, dot); if (was && !e.alive && e.kind === 'soldier') kills.push(`${b.t.toFixed(0)}s ${e.side} ${e.name} [${e.why}] in ${b.map.rooms[b.roomOf(e)]?.name} by ${src ? src.kind + ' ' + src.name : 'burn'}${src && e.side === 'def' && b.groups[e.group]?.setup ? (b.fromFront(e, src) ? ' FRONT' : ' FLANK') : ''}`); };
  let last = 0;
  while (!b.outcome && b.t < 900) { b.step(); if (b.t - last >= 20) { last = b.t; process.stdout.write(`-- t${b.t.toFixed(0)} def: ${b.groups.filter((g) => g.side === 'def').map((g) => `${g.order?.kind}${g.setup ? '(' + b.map.rooms[g.setup.room]?.name + '<' + b.map.rooms[g.setup.from]?.name + ')' : ''}:${b.members(g).length}`).join(' ')} | att: ${b.groups.filter((g) => g.side === 'att').map((g) => `${g.order?.kind}${g.order?.action ? '/' + g.order.action : ''}@${b.map.rooms[b.groupRoom(g)]?.name ?? 'out'}:${b.members(g).length}`).join(' ')}\n`); } }
  for (const e of b.events) if (!/Discovered|left the HQ/.test(e.text)) process.stdout.write(`${e.t.toFixed(0)}s ${e.side}: ${e.text}\n`);
  process.stdout.write(kills.join('\n') + '\n');
});
