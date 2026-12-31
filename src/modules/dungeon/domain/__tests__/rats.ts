import type { NpcsFile, NpcStats, SpawnsFile } from '../spawns';

const npc = (more: Partial<NpcStats> = {}): NpcStats => ({
  hp: [100, 100, 100],
  resists: [
    [0, 20, 40, 60],
    [0, 20, 40, 60],
    [0, 0, 0, 0],
  ],
  bounty: 1000,
  security: 0.01,
  signature: 40,
  speed: 400,
  orbitSpeed: 200,
  orbit: 5000,
  engage: 20000,
  gun: { range: [10000, 4000], shot: [30, 0, 0, 0], cycle: 3000 },
  ...more,
});
const MANY = Array.from({ length: 16 }, (_, i) => 101 + i);
/** 1、2 普通；3 会扰频；4、5 同名、数值不同，都会扰断；20 是炮台 */
export const npcsFile = (): NpcsFile => ({
  npcs: {
    1: npc(),
    2: npc({ hp: [200, 200, 200], bounty: 3000 }),
    3: npc({
      hp: [1000, 0, 0],
      bounty: 9000,
      abilities: { scram: { strength: [2], range: 20000, cycle: 5000, chance: 0.25 } },
    }),
    4: npc({ abilities: { disrupt: { strength: [1], range: 30000, cycle: 5000 } } }),
    5: npc({ bounty: 5000, abilities: { disrupt: { strength: [1], range: 30000, cycle: 5000 } } }),
    20: npc({ bounty: 0 }),
  },
  names: {
    1: { en: 'Butcher', zh: '屠夫' },
    2: { en: 'Savage', zh: '蛮人' },
    3: { en: 'Boss', zh: '头目' },
    4: { en: 'Twin', zh: '双子' },
    9: { en: 'Key', zh: '钥匙' },
    20: { en: 'Sentry', zh: '炮台甲' },
    ...Object.fromEntries(MANY.map((id) => [id, { en: `Gear ${id}` }])),
  },
  sections: [[{ en: 'Shield' }, [101, 103]]],
});
/** 101 的第 2 间：第 1 处刷新区离落点 10 公里（坐标 1000, 100, 0），第 2 处 30 公里 */
export const spawnsFile = (): SpawnsFile => ({
  client: 1,
  source: { name: 'W', url: 'u', licence: 'l', licenceUrl: 'lu', fetchedAt: 'f' },
  pages: [
    {
      title: 'Den',
      url: 'https://wiki.example/Den',
      revision: 5,
      timestamp: '2024-05-06T00:00:00Z',
    },
  ],
  dungeons: {
    101: {
      page: 0,
      groups: [
        {
          room: 1,
          wave: 0,
          spawn: [1000, 100, 0],
          rats: [{ types: [1, 2], count: 6, size: 'frigate' }],
        },
        {
          room: 1,
          wave: 0,
          away: [30000, 30000],
          checked: false,
          rats: [
            { types: [3], count: [1, 2], size: 'cruiser', trigger: 'wave:1:last' },
            { types: [1, 2], count: 1, size: 'frigate' },
          ],
        },
        {
          room: 1,
          wave: 1,
          spawn: [3000, 0, 0],
          maybe: 1,
          rats: [
            { types: [[4, 5]], count: 2, size: 'frigate', drops: [{ said: 'Key', types: [9] }] },
          ],
        },
        { room: 2, away: [40000, 50000], rats: [{ size: 'cruiser', name: 'Someone' }] },
      ],
      boxes: [
        {
          room: 2,
          name: 'Cargo',
          drops: [
            { said: 'Always a key', sure: true, task: true, types: [9] },
            { said: 'Pithum A-Type, Dread Guristas', kinds: [0, 1] },
          ],
        },
      ],
    },
  },
  several: { 102: 0 },
  kinds: [
    { name: 'Pithum A-Type', types: [101, 102] },
    { faction: 'dreadGuristas', types: MANY },
  ],
});
