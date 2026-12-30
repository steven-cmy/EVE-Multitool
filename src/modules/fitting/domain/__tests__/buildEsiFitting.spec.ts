import type { Fit } from '@eveshipfit/dogma-engine';
import { describe, expect, it } from 'vitest';
import { buildEsiFitting, esiFittingProblem, fitSignature, mutatedCount } from '../esiFitting';
import { NO_EXPORT_DETAILS } from '../exportDetails';

const fit = {
  ship: { type_id: 29984 },
  items: [
    { type_id: 2410, slot: { type: 'high', index: 0 }, state: 'active', charge: { type_id: 209 } },
    { type_id: 2410, slot: { type: 'high', index: 1 }, state: 'active', charge: { type_id: 209 } },
    { type_id: 1, slot: { type: 'medium', index: 2 }, state: 'active' },
    { type_id: 2, slot: { type: 'low', index: 3 }, state: 'offline' },
    { type_id: 3, slot: { type: 'rig', index: 0 }, state: 'active' },
    { type_id: 4, slot: { type: 'subsystem', index: 1 }, state: 'active' },
    { type_id: 2456, slot: { type: 'drone_bay' }, quantity: 5, state: 'active' },
    { type_id: 5, slot: { type: 'fighter_bay' }, quantity: 6, state: 'active' },
    { type_id: 20121, slot: { type: 'implant', index: 1 }, state: 'active' },
    { type_id: 209, slot: { type: 'cargo' }, quantity: 100, state: 'offline' },
  ],
} as unknown as Fit;

describe('buildEsiFitting', () => {
  it('每个槽位一件；弹药和脑插进货柜并合并', () => {
    const body = buildEsiFitting(fit, ' Tengu ', 'd', { ...NO_EXPORT_DETAILS, chargesLoaded: () => 40 });
    expect(body).toMatchObject({ name: 'Tengu', description: 'd', ship_type_id: 29984 });
    expect(body.items.map((item) => [item.flag, item.type_id, item.quantity])).toEqual([
      ['HiSlot0', 2410, 1],
      ['Cargo', 209, 180],
      ['HiSlot1', 2410, 1],
      ['MedSlot2', 1, 1],
      ['LoSlot3', 2, 1],
      ['RigSlot0', 3, 1],
      ['SubSystemSlot1', 4, 1],
      ['DroneBay', 2456, 5],
      ['FighterBay', 5, 6],
      ['Cargo', 20121, 1],
    ]);
  });

  it('按 ESI 的上限检查名称、描述和物品数', () => {
    const ok = buildEsiFitting(fit, '名'.repeat(50), 'x'.repeat(500));
    expect(esiFittingProblem(ok)).toBeUndefined();
    // 超长的描述不截断：截断会切坏标签
    const long = buildEsiFitting(fit, '名', 'x'.repeat(501));
    expect(long.description).toHaveLength(501);
    expect(esiFittingProblem(long)).toBe('description');
    expect(esiFittingProblem({ ...ok, name: '名'.repeat(51) })).toBe('name');
    expect(esiFittingProblem(buildEsiFitting(fit, '  '))).toBe('name');
    expect(esiFittingProblem({ ...ok, items: [] })).toBe('empty');
    expect(esiFittingProblem({ ...ok, items: Array(513).fill(ok.items[0]) })).toBe('tooMany');
  });

  it('有没有改动只看会存进游戏的内容', () => {
    const base = fitSignature(fit, 'a');
    const change = (index: number, patch: object) =>
      fitSignature(
        {
          ...fit,
          items: fit.items.map((item, at) => (at === index ? { ...item, ...patch } : item)),
        } as Fit,
        'a',
      );
    expect(fitSignature({ ...fit, items: [...fit.items].reverse() }, ' a ')).toBe(base);
    expect(change(0, { state: 'offline' })).toBe(base);
    expect(change(0, { type_id: 999 })).not.toBe(base);
    expect(change(0, { charge: { type_id: 998 } })).not.toBe(base);
    expect(change(6, { quantity: 99 })).not.toBe(base);
    expect(fitSignature(fit, 'b')).not.toBe(base);
  });

  it('数出突变装备和无人机', () => {
    const mutation = { base: 1, attributes: {} };
    const items = [{ ...fit.items[0]!, mutation }, { ...fit.items[6]!, mutation }, fit.items[1]!];
    expect(mutatedCount({ ...fit, items } as Fit)).toBe(6);
  });
});
