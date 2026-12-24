import { describe, expect, it } from 'vitest';
import {
  finishBlueprintPaste,
  finishStockPaste,
  libraryFromEsi,
  mergeLibrary,
  mergeStock,
  parseBlueprintPaste,
  parseLibraryJson,
  parseManualBlueprints,
  parseStock,
  parseStockPaste,
  serializeLibrary,
  stockCovers,
  stockFromAssets,
  type LibraryEntry,
  type RawBlueprint,
} from '../library';
import { inventionCandidates, optimize } from '../optimize';
import { compareNode } from '../profit';
import { calcBuild, resolvePlan } from '../resolve';
import { defaultPlanState, parsePlanState } from '../state';
import { T, fakeBook, fakeEnv, fakePrices } from './world';

const bp = (type_id: number, extra: Partial<RawBlueprint> = {}): RawBlueprint => ({
  type_id,
  quantity: -1,
  runs: -1,
  material_efficiency: 0,
  time_efficiency: 0,
  ...extra,
});
const entry = (blueprintTypeID: number, extra: Partial<LibraryEntry> = {}): LibraryEntry => ({
  blueprintTypeID,
  me: 10,
  te: 20,
  original: true,
  runs: Number.POSITIVE_INFINITY,
  ownedRuns: Number.POSITIVE_INFINITY,
  source: 'manual',
  ...extra,
});
const libraryOf = (...entries: LibraryEntry[]) => {
  const map = new Map(entries.map((e) => [e.blueprintTypeID, e] as const));
  return (id: number) => map.get(id);
};

describe('蓝图库合并', () => {
  it('同一张蓝图多份：原版优先，其次 ME 高、TE 高、流程多', () => {
    const esi = libraryFromEsi([
      [
        bp(1102, { quantity: -1, material_efficiency: 4, time_efficiency: 8 }),
        bp(1102, { quantity: -2, runs: 5, material_efficiency: 10, time_efficiency: 20 }),
        bp(5001, { quantity: -2, runs: 3, material_efficiency: 2, time_efficiency: 4 }),
        bp(5001, { quantity: -2, runs: 8, material_efficiency: 6, time_efficiency: 6 }),
        bp(5001, { quantity: -2, runs: 4, material_efficiency: 6, time_efficiency: 6 }),
      ],
    ]);
    const ship = esi.get(1102)!;
    expect(ship.original).toBe(true);
    expect(ship.me).toBe(4);
    expect(ship.runs).toBe(Number.POSITIVE_INFINITY);
    const frigate = esi.get(5001)!;
    expect(frigate.original).toBe(false);
    expect(frigate.me).toBe(6);
    expect(frigate.runs).toBe(8);
    // ME / TE 相同的拷贝流程数相加（8 + 4），ME 不同的不算
    expect(frigate.ownedRuns).toBe(12);
    expect(frigate.source).toBe('esi');
  });

  it('一叠没用过的原版（quantity 为正）也是原版', () => {
    expect(libraryFromEsi([[bp(1102, { quantity: 3 })]]).get(1102)!.original).toBe(true);
  });

  it('多个角色的蓝图合并：取各角色里最好的一张', () => {
    const esi = libraryFromEsi([
      [bp(1102, { quantity: -1, material_efficiency: 2 })],
      [bp(1102, { quantity: -1, material_efficiency: 9 }), bp(1100, { quantity: -1, material_efficiency: 1 })],
    ]);
    expect(esi.get(1102)!.me).toBe(9);
    expect(esi.get(1100)!.me).toBe(1);
  });

  it('手填覆盖 ESI，来源标成 manual；其余保持 ESI', () => {
    const esi = libraryFromEsi([[bp(1102, { quantity: -1, material_efficiency: 2 }), bp(1100, { quantity: -1, material_efficiency: 6 })]]);
    const merged = mergeLibrary(esi, [{ blueprintTypeID: 1102, me: 10, te: 20, original: true, runs: 1 }]);
    expect(merged.get(1102)).toMatchObject({ me: 10, te: 20, source: 'manual' });
    expect(merged.get(1100)).toMatchObject({ me: 6, source: 'esi' });
  });

  it('ME / TE 夹在合法范围内，损坏的行被丢弃', () => {
    const list = parseManualBlueprints([
      { blueprintTypeID: 1, me: 99, te: -5, original: true },
      { blueprintTypeID: 'x', me: 1 },
      null,
      { typeID: 2, me: 3, te: 4, original: false, runs: 0 },
    ]);
    expect(list).toEqual([
      { blueprintTypeID: 1, me: 10, te: 0, original: true, runs: 1 },
      { blueprintTypeID: 2, me: 3, te: 4, original: false, runs: 1 },
    ]);
  });
});

describe('导入 / 导出', () => {
  it('粘贴：名称或 typeID，缺省 ME / TE 为 0、缺省是原版；坏行跳过', () => {
    const { rows, skipped } = parseBlueprintPaste(
      ['Raven Blueprint, 10, 20, BPO', '1102\t4\t8\t12', 'Foo', 'Bar, x, 2', '# 注释', 'Baz  5  5  0'].join('\n'),
    );
    expect(rows).toEqual([
      { ref: 'Raven Blueprint', me: 10, te: 20, original: true, runs: 1 },
      { ref: 1102, me: 4, te: 8, original: false, runs: 12 },
      { ref: 'Foo', me: 0, te: 0, original: true, runs: 1 },
    ]);
    expect(skipped).toEqual(['Bar, x, 2', 'Baz  5  5  0']);
  });

  it('粘贴行落成蓝图时，解析不出的名称单独列出', () => {
    const { rows } = parseBlueprintPaste('Known, 5, 10, BPO\nNope, 1, 2, 3');
    const done = finishBlueprintPaste(rows, (ref) => (ref === 'Known' ? 1102 : undefined));
    expect(done.blueprints).toEqual([{ blueprintTypeID: 1102, me: 5, te: 10, original: true, runs: 1 }]);
    expect(done.unknown).toEqual(['Nope']);
  });

  it('JSON 导出再导入一致；坏行计入 skipped，非列表直接报错', () => {
    const manual = [
      { blueprintTypeID: 1102, me: 10, te: 20, original: true, runs: 1 },
      { blueprintTypeID: 5001, me: 2, te: 4, original: false, runs: 9 },
    ];
    expect(parseLibraryJson(serializeLibrary(manual))).toEqual({ blueprints: manual, skipped: 0 });
    const partial = parseLibraryJson(JSON.stringify({ blueprints: [...manual, { typeID: 'bad' }] }));
    expect(partial.blueprints).toHaveLength(2);
    expect(partial.skipped).toBe(1);
    expect(() => parseLibraryJson('{"a":1}')).toThrow();
    expect(() => parseLibraryJson('not json')).toThrow();
  });
});

describe('ME / TE 覆盖假设值', () => {
  const target = [{ typeID: T.ship, quantity: 10 }];
  const component = (plan: ReturnType<typeof resolvePlan>) =>
    plan.nodes.get(T.ship)!.materials.find((m) => m.typeID === T.component)!.quantity;

  it('没有蓝图库：T1 按假设 ME10 / TE20，来源是 assumed', () => {
    const plan = resolvePlan({ targets: target, overrides: {}, book: fakeBook(), env: fakeEnv() });
    const ship = plan.nodes.get(T.ship)!;
    expect(ship).toMatchObject({ me: 10, te: 20, origin: 'assumed', fromStock: 0 });
    expect(component(plan)).toBe(27);
  });

  it('库里的 ME 0 蓝图：材料按真实 ME 算，来源与蓝图信息写进节点', () => {
    const plan = resolvePlan({
      targets: target,
      overrides: {},
      book: fakeBook(),
      env: fakeEnv(),
      library: libraryOf(entry(1102, { me: 0, te: 0, source: 'esi' })),
    });
    const ship = plan.nodes.get(T.ship)!;
    expect(ship).toMatchObject({ me: 0, te: 0, origin: 'library' });
    expect(ship.blueprint).toMatchObject({ source: 'esi', original: true });
    expect(component(plan)).toBe(30); // 10 × 3 × 1.0
    // 任务时间也跟着 TE 变（TE 0 比假设的 TE 20 慢）
    const assumed = resolvePlan({ targets: target, overrides: {}, book: fakeBook(), env: fakeEnv() });
    expect(ship.jobPlan!.totalSeconds).toBeGreaterThan(assumed.nodes.get(T.ship)!.jobPlan!.totalSeconds);
  });

  it('库里只有某一张：其余仍用假设；反应不受蓝图库影响', () => {
    const plan = resolvePlan({
      targets: [...target, { typeID: T.booster, quantity: 2 }],
      overrides: {},
      book: fakeBook(),
      env: fakeEnv(),
      library: libraryOf(entry(1102, { me: 5 }), entry(2201, { me: 9 })),
    });
    expect(plan.nodes.get(T.ship)!.origin).toBe('library');
    expect(plan.nodes.get(T.booster)!.origin).toBe('assumed');
    expect(plan.nodes.get(T.polymer)!.origin).toBe('assumed');
    expect(plan.nodes.get(T.polymer)!.me).toBe(0);
  });
});

describe('T2 蓝图在库里：不再发明', () => {
  const target = [{ typeID: T.frigate, quantity: 20 }];
  it('没有蓝图：走发明链；有这张 T2 BPO：origin=library，没有发明和拷贝任务', () => {
    const without = resolvePlan({ targets: target, overrides: {}, book: fakeBook(), env: fakeEnv() });
    expect(without.inventions).toHaveLength(1);
    expect(without.nodes.get(T.frigate)!.origin).toBe('invented');
    const owned = resolvePlan({
      targets: target,
      overrides: {},
      book: fakeBook(),
      env: fakeEnv(),
      library: libraryOf(entry(5001, { me: 3, te: 6 })),
    });
    expect(owned.inventions).toHaveLength(0);
    expect(owned.jobs.some((job) => job.kind === 'invention' || job.kind === 'copying')).toBe(false);
    expect(owned.nodes.get(T.frigate)).toMatchObject({ origin: 'library', me: 3, te: 6 });
  });

  it('T2 BPC 剩余流程数限制单个任务的流程数，不够时给 bpcShort 警告', () => {
    const owned = resolvePlan({
      targets: target,
      overrides: {},
      book: fakeBook(),
      env: fakeEnv(),
      library: libraryOf(entry(5001, { original: false, runs: 8, ownedRuns: 8, me: 2, te: 4 })),
    });
    const node = owned.nodes.get(T.frigate)!;
    expect(node.jobPlan!.jobs.map((job) => job.runs)).toEqual([7, 7, 6]);
    expect(node.blueprint).toMatchObject({ ownedRuns: 8, neededRuns: 20 });
    expect(owned.warnings).toContainEqual({ kind: 'bpcShort', typeID: T.frigate, short: 12 });
  });

  it('流程数够用时没有警告', () => {
    const owned = resolvePlan({
      targets: target,
      overrides: {},
      book: fakeBook(),
      env: fakeEnv(),
      library: libraryOf(entry(5001, { original: false, runs: 10, ownedRuns: 30, me: 2, te: 4 })),
    });
    expect(owned.warnings.some((w) => w.kind === 'bpcShort')).toBe(false);
  });

  it('优化器：库里有就只剩一种办法；买造对比也按库里的蓝图', () => {
    const recipe = fakeBook().get(T.frigate)!;
    expect(inventionCandidates(recipe, undefined, [], entry(5001))).toEqual([{}]);
    const owned = optimize({
      targets: target,
      overrides: {},
      book: fakeBook(),
      env: fakeEnv(),
      prices: fakePrices(),
      objective: 'minCost',
      library: libraryOf(entry(5001, { me: 10, te: 20 })),
    });
    expect(owned.plan.inventions).toHaveLength(0);
    expect(owned.evaluations.get(T.frigate)!.invention).toBeUndefined();
    const withInvention = compareNode(fakeEnv(), recipe, 20, fakePrices());
    const compare = compareNode(fakeEnv(), recipe, 20, fakePrices(), { owned: entry(5001, { me: 10, te: 20 }) });
    expect(compare.invention).toBe(0);
    expect(withInvention.invention).toBeGreaterThan(0);
    expect(calcBuild(fakeEnv(), recipe, 20, undefined, undefined, undefined, entry(5001)).origin).toBe('library');
  });
});

describe('库存抵扣', () => {
  const ship10 = { targets: [{ typeID: T.ship, quantity: 10 }], overrides: {}, book: fakeBook(), env: fakeEnv() };

  it('没有库存时与原来完全一致', () => {
    const plain = resolvePlan(ship10);
    const empty = resolvePlan({ ...ship10, stock: {} });
    expect(empty.leaves).toEqual(plain.leaves);
    expect(empty.jobs).toEqual(plain.jobs);
  });

  it('先抵扣再取整：Component 需求 45，库存 20 → 只造 25 个（1 个流程）', () => {
    const plan = resolvePlan({ ...ship10, stock: { [T.component]: 20 } });
    const node = plan.nodes.get(T.component)!;
    expect(node).toMatchObject({ demand: 45, fromStock: 20, runs: 1, produced: 25, surplus: 0 });
    // 少造一个流程，少买的 Pyerite / Tritanium 也跟着少
    const plain = resolvePlan(ship10);
    expect(plan.leaves.get(T.pye)!).toBeLessThan(plain.leaves.get(T.pye)!);
  });

  it('库存全部覆盖一个造的节点：不开任务，也不再向下要材料', () => {
    const plain = resolvePlan(ship10);
    const plan = resolvePlan({ ...ship10, stock: { [T.widget]: 100 } });
    const widget = plan.nodes.get(T.widget)!;
    expect(widget).toMatchObject({ demand: 18, fromStock: 18, runs: 0, method: 'build', seconds: 0 });
    expect(widget.jobPlan).toBeUndefined();
    expect(plan.jobs.some((job) => job.typeID === T.widget)).toBe(false);
    // Widget 不造了，Component 的需求只剩 Ship 用的 27
    expect(plan.nodes.get(T.component)!.demand).toBe(27);
    expect(plain.nodes.get(T.component)!.demand).toBe(45);
  });

  it('叶子（原料）：买入数 = 需求 − 库存；库存比需求多就不用买', () => {
    const plain = resolvePlan(ship10);
    const need = plain.leaves.get(T.trit)!;
    const part = resolvePlan({ ...ship10, stock: { [T.trit]: 100 } });
    expect(part.leaves.get(T.trit)).toBe(need - 100);
    expect(part.nodes.get(T.trit)).toMatchObject({ demand: need, fromStock: 100 });
    const all = resolvePlan({ ...ship10, stock: { [T.trit]: need + 5 } });
    expect(all.leaves.has(T.trit)).toBe(false);
    expect(all.nodes.get(T.trit)!.fromStock).toBe(need);
  });

  it('目标产物本身不抵扣（计划是用来造它的）', () => {
    const plan = resolvePlan({ ...ship10, stock: { [T.ship]: 50 } });
    expect(plan.nodes.get(T.ship)).toMatchObject({ demand: 10, fromStock: 0, runs: 10 });
  });

  it('优化器按抵扣后的数量比较买 / 造，并沿用同一份库存', () => {
    const input = {
      targets: [{ typeID: T.ship, quantity: 10 }],
      overrides: {},
      book: fakeBook(),
      env: fakeEnv(),
      prices: fakePrices(),
      objective: 'minCost' as const,
    };
    const plain = optimize(input);
    const stocked = optimize({ ...input, stock: { [T.component]: 45 } });
    expect(stocked.plan.nodes.get(T.component)!.fromStock).toBe(45);
    expect(stocked.plan.leaves.has(T.pye)).toBe(false);
    const evaluation = stocked.evaluations.get(T.component)!;
    expect(evaluation.chosen).toBeDefined();
    expect(plain.plan.nodes.get(T.component)!.fromStock).toBe(0);
  });

  it('买造对比用抵扣后的数量（compareNode 收到的就是净需求）', () => {
    const recipe = fakeBook().get(T.component)!;
    const full = compareNode(fakeEnv(), recipe, 45, fakePrices());
    const net = compareNode(fakeEnv(), recipe, 25, fakePrices());
    expect(net.buy).toBe(25 * 400);
    expect(net.buy!).toBeLessThan(full.buy!);
  });
});

describe('库存解析与合并', () => {
  it('粘贴：制表符 / 逗号 / 两个空格 / 「名称 数量」「名称 x 数量」', () => {
    const { rows, skipped } = parseStockPaste(
      ['Tritanium\t1,000', 'Pyerite, 250', '35  12', 'Mexallon x 7', 'Isogen 3000', 'Nothing here', 'Bad\t0'].join('\n'),
    );
    expect(rows).toEqual([
      { ref: 'Tritanium', quantity: 1000 },
      { ref: 'Pyerite', quantity: 250 },
      { ref: 35, quantity: 12 },
      { ref: 'Mexallon', quantity: 7 },
      { ref: 'Isogen', quantity: 3000 },
    ]);
    expect(skipped).toEqual(['Nothing here', 'Bad\t0']);
  });

  it('同一物品多行相加；不认识的名称单独列出', () => {
    const { rows } = parseStockPaste('A, 5\nA, 7\nB, 1');
    const done = finishStockPaste(rows, (ref) => (ref === 'A' ? 34 : undefined));
    expect(done.stock).toEqual({ 34: 12 });
    expect(done.unknown).toEqual(['B']);
  });

  it('ESI 资产按 typeID 相加，多个来源合并，校验存档', () => {
    const esi = stockFromAssets([
      { type_id: 34, quantity: 100 },
      { type_id: 34, quantity: 50 },
      { type_id: 35, quantity: 0 },
    ]);
    expect(esi).toEqual({ 34: 150 });
    expect(mergeStock(esi, { 34: 10, 36: 3 })).toEqual({ 34: 160, 36: 3 });
    expect(parseStock({ 34: 5.9, 35: -1, x: 3, 36: 'a' })).toEqual({ 34: 5 });
    expect(stockCovers({ 34: 5 }, 34, 3)).toBe(3);
    expect(stockCovers({ 34: 5 }, 34, 9)).toBe(5);
    expect(stockCovers(undefined, 34, 9)).toBe(0);
  });
});

describe('计划存档里的蓝图库与库存', () => {
  it('默认值：用 ESI、没有手填；库存默认关闭', () => {
    const state = defaultPlanState();
    expect(state.library).toEqual({ useEsi: true, manual: [] });
    expect(state.stock).toEqual({ useEsi: false, locationIds: [], pasted: {}, enabled: false, usePile: true });
    expect(state.ownedCharacterIds).toEqual([]);
  });

  it('旧存档（没有这些字段）与损坏的字段退回默认，合法的保留', () => {
    expect(parsePlanState({ version: 1, targets: [] }).library).toEqual({ useEsi: true, manual: [] });
    const parsed = parsePlanState({
      library: { useEsi: false, manual: [{ blueprintTypeID: 1102, me: 8, te: 16, original: true }, 5] },
      stock: { enabled: true, useEsi: true, locationIds: [60003760, 'x', 60003760], pasted: { 34: 100, 35: -5 } },
      ownedCharacterIds: [1, 2, 'a', 1],
    });
    expect(parsed.library.useEsi).toBe(false);
    expect(parsed.library.manual).toEqual([{ blueprintTypeID: 1102, me: 8, te: 16, original: true, runs: 1 }]);
    expect(parsed.stock).toEqual({ enabled: true, useEsi: true, locationIds: [60003760], pasted: { 34: 100 }, usePile: true });
    expect(parsed.ownedCharacterIds).toEqual([1, 2]);
  });
});
