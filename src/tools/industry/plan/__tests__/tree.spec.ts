import { describe, expect, it } from 'vitest';
import { resolvePlan } from '../resolve';
import { defaultPlanState, parsePlanState } from '../state';
import { buildTreeRows } from '../tree';
import { T, fakeBook, fakeEnv } from './world';

describe('buildTreeRows', () => {
  const plan = resolvePlan({ book: fakeBook(), env: fakeEnv(), overrides: {}, targets: [{ typeID: T.ship, quantity: 10 }] });

  it('同一物品只展开一次，其余出现处标「已合并」', () => {
    const rows = buildTreeRows(plan, new Set());
    const components = rows.filter((row) => row.typeID === T.component);
    expect(components).toHaveLength(2);
    expect(components.map((row) => row.merged)).toEqual([false, true]);
    expect(components[0]!.quantity).toBe(27);
    expect(components[1]!.quantity).toBe(18);
    expect(rows[0]).toMatchObject({ typeID: T.ship, depth: 0, quantity: 10, expandable: true });
    expect(new Set(rows.map((row) => row.key)).size).toBe(rows.length);
  });

  it('折叠后不展开其下层', () => {
    const rows = buildTreeRows(plan, new Set([T.ship]));
    expect(rows).toHaveLength(1);
    expect(rows[0]!.expanded).toBe(false);
  });
});

describe('parsePlanState', () => {
  it('损坏的存档退回默认值，字段逐个校验', () => {
    expect(parsePlanState(null)).toEqual(defaultPlanState());
    const state = parsePlanState({
      targets: [{ typeID: 5, quantity: 3 }, { typeID: -1, quantity: 2 }, { typeID: 5, quantity: 9 }],
      overrides: { 34: 'buy', 35: 'auto', x: 'build' },
      selfSources: { 34: { unitCost: -1, perHour: 10 } },
      facilities: { manufacturing: 'f1', reaction: 7 },
      characterId: 'esi-1',
      characterChosen: true,
    });
    expect(state.targets).toEqual([{ typeID: 5, quantity: 3 }]);
    expect(state.overrides).toEqual({ 34: 'buy' });
    expect(state.selfSources[34]).toEqual({ unitCost: 0, perHour: 10 });
    expect(state.facilities.manufacturing).toBe('f1');
    expect(state.facilities.reaction).toBe(defaultPlanState().facilities.reaction);
    expect(state.characterChosen).toBe(true);
  });
});
