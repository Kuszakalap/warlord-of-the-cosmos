import { it } from 'vitest';
import { aiHQ, PERSONALITIES, type PersonalityKey } from '@/data/hq';
import { BattleMap } from './sim/map';
import { appendFileSync } from 'fs';
it('entry paths', () => {
  let bad = 0, n = 0;
  for (const pers of Object.keys(PERSONALITIES) as PersonalityKey[])
    for (let seed = 1; seed <= 25; seed++) {
      const M = new BattleMap(aiHQ(seed, pers, 1));
      const core = M.freeCells(M.coreRoom)[0]!;
      for (const e of M.entryRooms) {
        n++;
        const from = M.freeCells(e)[0]!;
        const p = M.path(from, core, undefined, undefined, 200000, 'def');
        if (!p) {
          bad++;
          // which room is the blocker: rooms whose free cells split
          appendFileSync('/tmp/ep.txt', `${pers} ${seed} entry ${M.rooms[e]!.name}: no walk path to the command room\n`);
        }
      }
    }
  appendFileSync('/tmp/ep.txt', `bad ${bad} of ${n}\n`);
}, 600000);
