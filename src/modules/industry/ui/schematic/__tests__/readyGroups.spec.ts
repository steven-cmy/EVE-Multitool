import { describe, expect, it } from 'vitest';
import type { JobReadiness } from '@/modules/industry/store/useJobReadiness';
import type { SchematicRow } from '../../IndustrySchematic.vue';
import { materialGroup, schematicStates } from '../readyGroups';

const row = { key: 'minerals', label: '矿物', icon: 'minerals', tiles: [{ typeID: 34, name: 'Tritanium', quantity: 100 }] } as SchematicRow;
const base = {
  active: true,
  simulated: false,
  skills: [{ typeID: 3380, need: 1, have: 0, state: 'missing' }],
  blueprint: { state: 'missing' },
  slots: { state: 'ok' },
  stock: { 34: 10 },
} as unknown as JobReadiness;

describe('没登录时的模拟状态', () => {
  it('技能、材料、蓝图和槽位都是模拟，不报缺少', () => {
    const states = schematicStates([row], { ...base, simulated: true });
    expect([states.rows.minerals, states.materials, states.skills, states.all, states.blueprint, states.job]).toEqual(
      Array(6).fill('sim'),
    );
    expect(materialGroup(row, { ...base, simulated: true })?.items[0]?.have).toBeUndefined();
  });

  it('设施做不了这个活动时，模拟也要报出来', () => {
    expect(schematicStates([row], { ...base, simulated: true, blocked: 'x' }).job).toBe('missing');
  });

  it('登录后照常判断', () => {
    expect(schematicStates([row], base).materials).toBe('missing');
  });

  it('没放蓝图时什么都不判断', () => {
    expect(schematicStates([row], { ...base, active: false, simulated: true }).materials).toBe('idle');
  });
});
