import { describe, expect, it } from 'vitest';
import { isWeaponModule, moduleSlotKind, shipSlots } from '../slots';
import type { SdeTypeDogma } from '@/core/sde';

const rifter: SdeTypeDogma = {
  typeID: 587,
  dogmaAttributes: [
    { attributeID: 14, value: 3 },
    { attributeID: 13, value: 3 },
    { attributeID: 12, value: 4 },
    { attributeID: 1137, value: 3 },
    { attributeID: 102, value: 3 },
    { attributeID: 101, value: 2 },
  ],
  dogmaEffects: [],
};

describe('shipSlots', () => {
  it('裂谷级：3 高 / 3 中 / 4 低 / 3 改装件 / 3 炮台 / 2 发射器', () => {
    expect(shipSlots(rifter)).toEqual({
      high: 3,
      mid: 3,
      low: 4,
      rig: 3,
      turret: 3,
      launcher: 2,
    });
  });

  it('没有 dogma 时全部为 0', () => {
    expect(shipSlots(undefined)).toEqual({
      high: 0,
      mid: 0,
      low: 0,
      rig: 0,
      turret: 0,
      launcher: 0,
    });
  });

  it('缺少某个属性时该项为 0', () => {
    expect(
      shipSlots({ typeID: 1, dogmaAttributes: [{ attributeID: 14, value: 5 }], dogmaEffects: [] })
        .high,
    ).toBe(5);
    expect(
      shipSlots({ typeID: 1, dogmaAttributes: [{ attributeID: 14, value: 5 }], dogmaEffects: [] })
        .mid,
    ).toBe(0);
  });
});

describe('moduleSlotKind', () => {
  it('标记效果决定槽位', () => {
    expect(moduleSlotKind([12])).toBe('high');
    expect(moduleSlotKind([13])).toBe('mid');
    expect(moduleSlotKind([11])).toBe('low');
    expect(moduleSlotKind([2663])).toBe('rig');
    expect(moduleSlotKind([3772])).toBe('subsystem');
  });

  it('没有标记效果时是 unknown', () => {
    expect(moduleSlotKind([])).toBe('unknown');
    expect(moduleSlotKind([9999])).toBe('unknown');
  });

  it('多个标记效果时按 11 → 12 → 13 → 2663 → 3772 的顺序取第一个', () => {
    expect(moduleSlotKind([13, 12])).toBe('high');
  });
});

describe('isWeaponModule', () => {
  it('炮台（42）和发射器（40）都算武器', () => {
    expect(isWeaponModule([42])).toBe(true);
    expect(isWeaponModule([40])).toBe(true);
    expect(isWeaponModule([11])).toBe(false);
  });
});
