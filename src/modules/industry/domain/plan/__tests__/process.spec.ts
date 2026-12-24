import { describe, expect, it } from 'vitest';
import { chooseProcess, markCheapest, processesOf, processScope, processStatus, PROCESSES, withBuilt, withDecisions, type ProcessScope, type Sources } from '../process';
import { defaultPlanState, parsePlanState } from '../state';
import type { Recipe, RecipeBook } from '../types';

const recipe = (kind: Recipe['kind'], typeID: number, materials: number[], extra: Partial<Recipe> = {}): [number, Recipe] => [
  typeID,
  { kind, blueprintTypeID: typeID + 1000, productTypeID: typeID, outputQuantity: 1, baseTimeSeconds: 60, materials: materials.map((id) => ({ typeID: id, quantity: 1 })), maxProductionLimit: 10, ...extra },
];
const invention = { t1BlueprintTypeID: 99, copySeconds: 1, t1Materials: [], datacores: [], baseRuns: 1 } as unknown as Recipe['invention'];
// 1 成品（T2）← 2 组件 ← 3 反应 ← 4 气云；2 ← 5 矿物、6 行星产物 ← 7 行星原材料
const book: RecipeBook = new Map([
  recipe('manufacturing', 1, [2], { invention }),
  recipe('manufacturing', 2, [3, 5, 6], { copySeconds: 10 }),
  recipe('reaction', 3, [4]),
  recipe('planetary', 6, [7]),
]);
const scopeWith = (priced: number[]): ProcessScope =>
  processScope({
    targets: [1],
    universe: [1, 2, 3, 4, 5, 6, 7],
    book,
    supplies: new Map([[4, 'mining'], [7, 'pi']]),
    ores: [
      { typeID: 50, materials: [{ materialTypeID: 5 }] },
      { typeID: 51, materials: [{ materialTypeID: 999 }] },
    ],
    priced: (typeID) => priced.includes(typeID),
  });
const scope = scopeWith([1, 2]);
const sources = (): Sources => defaultPlanState();
const all = (choice: 'buy' | 'build', from = sources(), within = scope) => PROCESSES.reduce((now, process) => chooseProcess(now, within, process, choice), from);
const statuses = (now: Sources, within = scope) => PROCESSES.map((process) => processStatus(now, within, process));

describe('按流程选来源', () => {
  it('每个流程管哪些东西：成品自己不算，图纸除外；只管用得上的矿', () => {
    expect(scope.items).toEqual({ manufacturing: [2], reaction: [3], blueprint: [1, 2], planetary: [6], refining: [5], mining: [4] });
    expect([scope.raw, scope.ores]).toEqual([[7], [50]]);
    expect(processesOf(scope)).toEqual([...PROCESSES]);
    expect(processesOf({ ...scope, items: { ...scope.items, reaction: [], mining: [] }, ores: [] })).toEqual(['manufacturing', 'blueprint', 'planetary', 'refining']);
  });

  it('全部自己造做到最源头，全部买再全部换回来', () => {
    const built = all('build');
    expect(built.overrides).toEqual({ 2: 'build', 3: 'build', 6: 'build' });
    expect(Object.keys(built.selfSources)).toEqual(['4', '7']);
    expect(built.refining).toMatchObject({ enabled: true, items: [5], mine: { 50: 0 } });
    expect(built.inventions[1]).toMatchObject({ t2: 'invent', t1: 'copy' });
    expect(statuses(built)).toEqual(PROCESSES.map(() => 'build'));

    const bought = all('buy', built);
    expect([bought.overrides, bought.selfSources, bought.refining.enabled, bought.refining.mine]).toEqual([{}, {}, false, {}]);
    expect(bought.blueprints).toMatchObject({ 1: { way: 'buyCopy' }, 2: { way: 'buyCopy' } });
    expect(statuses(bought)).toEqual(PROCESSES.map(() => 'buy'));
  });

  it('填过的产量和价格留着；没有价格的图纸不换成买', () => {
    const start: Sources = { ...sources(), selfSources: { 4: { unitCost: 5, perHour: 100 } }, blueprints: { 2: { way: 'copy', copyPrice: 9 } } };
    const built = all('build', start);
    expect(built.selfSources[4]).toEqual({ unitCost: 5, perHour: 100 });
    // 自己拷贝也是自己的
    expect(built.blueprints[2]).toEqual({ way: 'copy', copyPrice: 9 });
    const partly = scopeWith([2]);
    const bought = chooseProcess(built, partly, 'blueprint', 'buy');
    expect(bought.blueprints[2]).toEqual({ way: 'buyCopy', copyPrice: 9 });
    expect(bought.inventions[1]!.t2).toBe('invent');
    expect(processStatus(bought, partly, 'blueprint')).toBe('buy');
  });

  it('逐个改过后是混合；和按省钱选的时候不一样了也不再算省钱', () => {
    const marked = markCheapest(withBuilt(sources(), scope, 'manufacturing', [2]), scope, ['manufacturing', 'planetary']);
    expect(processStatus(marked, scope, 'manufacturing')).toBe('cheapest');
    expect(processStatus(marked, { ...scope, targets: [1, 8] }, 'manufacturing')).toBe('build');
    expect(processStatus({ ...marked, overrides: {} }, scope, 'manufacturing')).toBe('buy');
    expect(processStatus({ ...marked, overrides: { 6: 'build' } }, scope, 'planetary')).toBe('mixed');
  });

  it('发明选了自动的写成比较的结果，指定过的不动', () => {
    const auto = chooseProcess(sources(), scope, 'blueprint', 'cheapest');
    expect(withDecisions(auto, new Map([[1, { t2: 'buy', t1: 'copy' }]])).inventions[1]!.t2).toBe('buy');
    const picked = all('build');
    expect(withDecisions(picked, new Map([[1, { t2: 'buy', t1: 'buy' }]])).inventions[1]).toMatchObject({ t2: 'invent', t1: 'copy' });
  });

  it('存档里记得是按省钱选的，乱写的丢掉', () => {
    const state = { ...defaultPlanState(), cheapest: { reaction: '1:3' } };
    expect(parsePlanState(JSON.parse(JSON.stringify(state)))!.cheapest).toEqual({ reaction: '1:3' });
    expect(parsePlanState({ ...state, cheapest: { reaction: 5, other: 'x' } })!.cheapest).toEqual({});
  });
});
