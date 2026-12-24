import { describe, expect, it } from 'vitest';
import { facilityOfTier, outputPerHour, productsOfTier, rawMaterials } from '@/shared/planetary/graph';
import { graph, idOf, records } from './helpers';

describe('配方图（SDE 实测数据）', () => {
  it('68 条配方，层级数量 15 / 15 / 24 / 21 / 8（P0 / P1 / P2 / P3 / P4）', () => {
    expect(records).toHaveLength(68);
    expect(graph.schematics).toHaveLength(68);
    expect(rawMaterials(graph)).toHaveLength(15);
    expect([1, 2, 3, 4].map((t) => productsOfTier(graph, t as 1)).map((l) => l.length)).toEqual([15, 24, 21, 8]);
  });

  it('各层配方形状：P1 3000→20/1800s，P2 40+40→5，P3 10…→3，P4 3 种输入→1', () => {
    const shape = (tier: 1 | 2 | 3 | 4) =>
      new Set(
        productsOfTier(graph, tier).map((id) => {
          const s = graph.byOutput.get(id)!;
          return `${s.cycleTime}|${s.inputs.map((i) => i.quantity).join(',')}->${s.output.quantity}`;
        }),
      );
    expect(shape(1)).toEqual(new Set(['1800|3000->20']));
    expect(shape(2)).toEqual(new Set(['3600|40,40->5']));
    expect(shape(3)).toEqual(new Set(['3600|10,10->3', '3600|10,10,10->3']));
    expect(shape(4)).toEqual(new Set(['3600|6,6,6->1', '3600|6,40,6->1']));
  });

  it('P4 里恰有 3 个含一份 P1（6,40,6），层级仍是 4', () => {
    const withP1 = productsOfTier(graph, 4).filter((id) =>
      graph.byOutput.get(id)!.inputs.some((i) => graph.tier.get(i.typeID) === 1),
    );
    expect(withP1).toHaveLength(3);
  });

  it('工厂种类与每小时满负荷产出', () => {
    expect([1, 2, 3, 4].map((t) => facilityOfTier(t as 1))).toEqual(['basic', 'advanced', 'advanced', 'highTech']);
    expect(outputPerHour(graph.byOutput.get(idOf('Water'))!)).toBe(40);
    expect(outputPerHour(graph.byOutput.get(idOf('Superconductors'))!)).toBe(5);
  });
});
