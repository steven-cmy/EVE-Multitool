// @vitest-environment node
/** 检查脚本：要查哪些、怎么分给几个线程、结果怎么对账 */
import { describe, expect, it } from 'vitest';
import { effectKeyOf } from '../../scripts/model-preview/assemble.mjs';
import { batchesOf, listJobs, summaryOf } from '../../scripts/model-preview/checkJobs.mjs';

const model = (hull: string, name: string, more = {}) => ({
  hull,
  faction: 'own',
  race: 'caldari',
  backdrop: 'caldari',
  name: { en: name },
  ...more,
});
const models = new Map<number, ReturnType<typeof model>>([
  [1, model('b', 'Rifter')],
  [2, model('a', 'Raven')],
  [3, model('a', 'Raven NPC')],
  [4, model('a', 'Raven Navy', { faction: 'navy' })],
  [5, model('t3', 'Tengu', { slots: true })],
  [6, model('', 'Gun', { turret: 'res:/gun' })],
]);
const skin = (id: number, faction: string, ships: number[]) => ({
  id,
  name: { en: `Skin ${id}` },
  look: { faction },
  ships,
});
const skins = [skin(10, 'red', [1, 2]), skin(11, 'red', [2, 4]), skin(12, 'blue', [2])];
const optionsOf = async (_model: unknown, chosen: { skin?: number; parts?: number[] }) => ({
  look: skins.find(({ id }) => id === chosen.skin)?.look,
  parts: chosen.parts,
});
const list = () => listJobs({ models, skins, parts: true, optionsOf });

describe('检查哪些', () => {
  it('只有名称不同的算一种外观；每款涂装配每艘能用的船；子系统 81 种', async () => {
    const jobs = await list();
    const names = (title: string) => jobs.filter((job) => job.title === title).map((j) => j.name);
    expect(names('models')).toEqual([
      '6 Gun',
      '2 Raven',
      '4 Raven Navy',
      '1 Rifter',
      '5 Tengu',
    ]);
    expect(names('skins')).toEqual([
      '10 Skin 10 / 2 Raven',
      '11 Skin 11 / 2 Raven',
      '12 Skin 12 / 2 Raven',
      '11 Skin 11 / 4 Raven Navy',
      '10 Skin 10 / 1 Rifter',
    ]);
    expect(new Set(names('subsystems')).size).toBe(81);
  });

  it('不查涂装和子系统时只有外观', async () => {
    expect(await listJobs({ models, optionsOf })).toHaveLength(5);
  });
});

describe('分给几个线程', () => {
  it('每一件正好分到一次，同一种船体、同一个势力的在同一批', async () => {
    const jobs = await list();
    const batches = batchesOf(jobs);
    expect(batches.flat().sort((a, b) => a - b)).toEqual(jobs.map((_, n) => n));
    const where = new Map<string, number>();
    batches.forEach((batch, at) => {
      for (const n of batch) {
        const { title, model: ship, options } = jobs[n]!;
        if (title === 'subsystems') continue;
        const key = `${ship.hull}|${options.look?.faction ?? ship.faction}`;
        expect(where.get(key) ?? at).toBe(at);
        where.set(key, at);
      }
    });
  });

  it('多的排前面', async () => {
    const sizes = batchesOf(await list()).map((batch) => batch.length);
    expect(sizes).toEqual([...sizes].sort((a, b) => b - a));
  });
});

describe('对账', () => {
  const job = (title: string, name: string) => ({
    title,
    name,
    model: model('a', name),
    options: {},
  });
  it('没有结果的也算失败', () => {
    const jobs = [job('models', 'one'), job('models', 'two'), job('skins', 'three')];
    expect(summaryOf(jobs, [{}, { error: 'broken' }])).toEqual([
      { title: 'models', total: 2, failed: ['two: broken'] },
      { title: 'skins', total: 1, failed: ['three: not checked'] },
    ]);
  });
});

describe('哪些可以共用一份特效', () => {
  const ship = model('a', 'Raven') as never;
  const key = (source: object, geometry = 'res:/a.gr2', options = {}) =>
    effectKeyOf({ ...(ship as object), ...source } as never, { geometry }, options as never);
  it('共用模型的两种船体、有没有跃迁、势力和活动都要分开', () => {
    const keys = [
      key({}),
      key({ hull: 'b' }),
      key({ warps: true }),
      key({ faction: 'navy' }),
      key({}, 'res:/a.gr2', { look: { faction: 'red' } }),
      key({}, 'res:/a.gr2', { events: ['xmas'] }),
      key({}, 'res:/b.gr2'),
    ];
    expect(new Set(keys).size).toBe(keys.length);
    expect(key({ name: { en: 'other' } })).toBe(key({}));
  });
});
