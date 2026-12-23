// @vitest-environment jsdom
import { describe, expect, it } from 'vitest';
import type { Fit } from '@eveshipfit/dogma-engine';
import { allocateDrones, allocateFighters, type LaunchLimits } from '../launch';
import { addDrone, droneStacks, fighterStacks, normalizeBays, setDroneQuantity } from '../model';
import { MAX_TABS, newFitTarget } from '../tabs';
import { isTextEditingTarget } from '@/shared/ui/pasteShortcut';
import { dominantRepairLayer } from '../repair';

const limits: LaunchLimits = {
  bandwidth: 125,
  maxDrones: 5,
  tubes: 3,
  droneBandwidth: { 1: 5, 2: 25 },
  squadronSize: { 10: 6, 11: 9 },
  classTubes: { light: 3, support: 2, heavy: 0 },
  fighterClass: { 10: 'light', 11: 'support', 12: 'heavy' },
};

describe('allocateDrones', () => {
  it('可控数量上限：带宽够 25 架也只能放 5 架', () => {
    const result = allocateDrones([{ typeID: 1, quantity: 10 }], { 1: 10 }, limits);
    expect(result.counts[1]).toBe(5);
    expect(result.max[1]).toBe(5);
  });

  it('多种无人机共享数量与带宽', () => {
    const stacks = [
      { typeID: 2, quantity: 5 },
      { typeID: 1, quantity: 10 },
    ];
    const result = allocateDrones(stacks, { 2: 3, 1: 10 }, { ...limits, bandwidth: 80 });
    expect(result.counts).toEqual({ 2: 3, 1: 1 });
    // 重型：另一种占 1 个名额和 5 带宽，还能放 3 架
    expect(result.max).toEqual({ 2: 3, 1: 1 });
  });

  it('没放出的类型不占后面类型的上限', () => {
    const stacks = [
      { typeID: 2, quantity: 5 },
      { typeID: 1, quantity: 10 },
    ];
    expect(allocateDrones(stacks, { 1: 2 }, limits).max).toEqual({ 2: 3, 1: 5 });
  });

  it('限制未知时只按库存裁剪', () => {
    expect(allocateDrones([{ typeID: 1, quantity: 3 }], { 1: 9 }, undefined).counts[1]).toBe(3);
  });
});

describe('allocateFighters', () => {
  it('一个发射管放一个中队', () => {
    const stacks = [
      { typeID: 10, quantity: 12 },
      { typeID: 11, quantity: 27 },
    ];
    const result = allocateFighters(stacks, { 10: 12, 11: 27 }, limits);
    // 6+6 占两个管，剩下一个管放 9 架
    expect(result.counts).toEqual({ 10: 12, 11: 9 });
    expect(result.max).toEqual({ 10: 12, 11: 9 });
  });

  it('每一类还受自己的发射管上限限制', () => {
    const stacks = [
      { typeID: 10, quantity: 30 },
      { typeID: 12, quantity: 6 },
    ];
    const result = allocateFighters(stacks, { 10: 30, 12: 6 }, { ...limits, tubes: 5 });
    // 轻型最多 3 管（18 架），没有重型管
    expect(result.counts).toEqual({ 10: 18, 12: 0 });
  });
});

describe('normalizeBays', () => {
  it('发射管里的舰载机并回机库并记为放出，仓储能看到全部', () => {
    const fit: Fit = {
      ship: { type_id: 23911 },
      items: [
        { type_id: 10, slot: { type: 'fighter_bay' }, quantity: 18, state: 'offline' },
        { type_id: 10, slot: { type: 'fighter_tube', index: 0 }, quantity: 6, state: 'active' },
        { type_id: 11, slot: { type: 'fighter_tube', index: 1 }, quantity: 3, state: 'active' },
      ],
    };
    const result = normalizeBays(fit);
    expect(fighterStacks(result.fit)).toEqual([
      { typeID: 10, quantity: 24 },
      { typeID: 11, quantity: 3 },
    ]);
    expect(result.fit.items.every((item) => item.slot.type === 'fighter_bay')).toBe(true);
    expect(result.launched).toEqual({ 10: 6, 11: 3 });
    expect(normalizeBays(result.fit).fit).toBe(result.fit);
  });

  it('合并引擎导入时拆开的无人机，改库存数量不会翻倍', () => {
    const fit: Fit = {
      ship: { type_id: 645 },
      items: [
        { type_id: 1, slot: { type: 'drone_bay' }, quantity: 5, state: 'active' },
        { type_id: 1, slot: { type: 'drone_bay' }, quantity: 5, state: 'offline' },
      ],
    };
    const { fit: merged } = normalizeBays(fit);
    expect(merged.items).toHaveLength(1);
    expect(droneStacks(setDroneQuantity(merged, 1, 8))).toEqual([{ typeID: 1, quantity: 8 }]);
    expect(droneStacks(addDrone(merged, 1))).toEqual([{ typeID: 1, quantity: 11 }]);
  });
});

describe('newFitTarget', () => {
  const empty: Fit = { ship: { type_id: 0 }, items: [] };
  const used: Fit = { ship: { type_id: 587 }, items: [] };

  it('空标签页复用，非空开新页，开满拒绝', () => {
    expect(newFitTarget(1, empty)).toBe('reuse');
    expect(newFitTarget(MAX_TABS, empty)).toBe('reuse');
    expect(newFitTarget(1, used)).toBe('new');
    expect(newFitTarget(0, undefined)).toBe('new');
    expect(newFitTarget(MAX_TABS, used)).toBe('full');
  });
});

describe('isTextEditingTarget', () => {
  it('文字输入处不拦截撤销快捷键', () => {
    const input = document.createElement('input');
    const checkbox = Object.assign(document.createElement('input'), { type: 'checkbox' });
    const editable = document.createElement('div');
    editable.setAttribute('contenteditable', 'true');
    const child = editable.appendChild(document.createElement('span'));
    expect(isTextEditingTarget(input)).toBe(true);
    expect(isTextEditingTarget(document.createElement('textarea'))).toBe(true);
    expect(isTextEditingTarget(child)).toBe(true);
    expect(isTextEditingTarget(checkbox)).toBe(false);
    expect(isTextEditingTarget(document.body)).toBe(false);
    expect(isTextEditingTarget(window)).toBe(false);
  });
});

describe('dominantRepairLayer', () => {
  it('默认显示维修量最大的层', () => {
    const none = { shield: { hp: 0 }, armor: { hp: 0 }, hull: { hp: 0 } };
    expect(dominantRepairLayer({ ...none, armor: { hp: 100 } })).toBe('armor');
    expect(dominantRepairLayer({ ...none, shield: { hp: 80 }, armor: { hp: 20 } })).toBe('shield');
    expect(dominantRepairLayer(none)).toBe('passiveShield');
  });
});
