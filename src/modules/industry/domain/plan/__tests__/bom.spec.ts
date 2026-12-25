import { describe, expect, it } from 'vitest';
import { bomOf, bomText, boughtHere, everything, madeHere, outsideOf, outstanding, purchases, shortOf, splitLine, type BomSite } from '../bom';
import { ANYWHERE, finishStep, startStep, type Flow, type PlanRun, type RunStep } from '../run';

const [JITA, HOME, REACT] = [1, 2, 3];
const [ORE, BAR, PART, SHIP, GOO] = [10, 20, 30, 40, 50];
const flow = (typeID: number, quantity: number, place: number): Flow => ({ typeID, quantity, place });
const step = (id: string, kind: RunStep['kind'], takes: Flow[], gives: Flow[], extra: Partial<RunStep> = {}): RunStep => ({ id, kind, status: 'todo', takes, gives, start: 0, end: 0, ...extra });
const job = (typeID: number): RunStep['job'] => ({ kind: 'manufacturing', typeID, blueprintTypeID: typeID + 1000, runs: 1 });
const haul = (from: number, to: number, kind: string, items: [number, number][]) =>
  step(`${kind}:${from}:${to}`, 'haul', items.map(([id, n]) => flow(id, n, from)), items.map(([id, n]) => flow(id, n, to)), { leg: { key: `${kind}:${from}:${to}`, from, to, mode: 'self' } });
const runOf = (steps: RunStep[], patch: Partial<PlanRun> = {}): PlanRun => ({
  startedAt: 0,
  sites: { materials: JITA, engineering: HOME, reaction: REACT, products: JITA },
  links: [],
  steps,
  opening: [],
  baseline: { finish: 0, steps: [] },
  revision: 0,
  ...patch,
});
const lineOf = (sites: BomSite[], place: number, typeID: number) => sites.find((site) => site.place === place)?.lines.find((line) => line.typeID === typeID);

const steps = [
  step('buy', 'buy', [], [flow(BAR, 100, JITA)], { cost: 500 }),
  haul(JITA, HOME, 'in', [[BAR, 100]]),
  step('part', 'job', [flow(BAR, 60, HOME)], [flow(PART, 5, HOME)], { job: job(PART) }),
  step('ship', 'job', [flow(PART, 5, HOME), flow(BAR, 40, HOME)], [flow(SHIP, 1, HOME)], { job: job(SHIP) }),
  haul(HOME, JITA, 'out', [[SHIP, 1]]),
];

describe('按地点的物料清单', () => {
  it('采购地点写买什么、运到哪；生产地点写缺的从哪来', () => {
    const sites = bomOf(runOf(steps));
    expect(sites.map((site) => [site.place, site.roles])).toEqual([
      [JITA, ['buy']],
      [HOME, ['engineering']],
    ]);
    expect(lineOf(sites, JITA, BAR)).toMatchObject({ need: 100, have: 0, missing: 0, to: [{ place: HOME, quantity: 100 }] });
    expect(boughtHere(lineOf(sites, JITA, BAR)!)).toMatchObject({ quantity: 100, cost: 500 });
    expect(lineOf(sites, HOME, BAR)).toMatchObject({ need: 100, sources: [{ kind: 'haul', from: JITA, quantity: 100 }] });
    expect(lineOf(sites, HOME, PART)!.sources).toEqual([expect.objectContaining({ kind: 'make', quantity: 5 })]);
    // 成品是产出，不用备
    expect(sites.flatMap((site) => site.lines).some((line) => line.typeID === SHIP)).toBe(false);
    // 买的只在采购地点算一次
    expect(sites.flatMap((site) => site.lines).reduce((sum, line) => sum + (boughtHere(line)?.quantity ?? 0), 0)).toBe(100);
    expect(outstanding(sites[1]!)).toEqual([{ typeID: BAR, quantity: 100 }]);
    // 要运来的不能再买一次；当地造的不算还缺
    expect([purchases(sites[0]!), purchases(sites[1]!)]).toEqual([[{ typeID: BAR, quantity: 100 }], []]);
    const part = lineOf(sites, HOME, PART)!;
    expect([madeHere(part), outsideOf(part), shortOf(part)]).toEqual([true, 0, 5]);
    expect(madeHere(lineOf(sites, HOME, BAR)!)).toBe(false);
  });

  it('跟着执行进度变：买到的算已有，路上的单独写，用掉的不再要', () => {
    let run = finishStep(runOf(steps), 'buy', 1);
    let sites = bomOf(run);
    expect(lineOf(sites, JITA, BAR)).toMatchObject({ need: 100, have: 100, sources: [] });
    expect(shortOf(lineOf(sites, JITA, BAR)!)).toBe(0);
    run = startStep(run, 'in:1:2', 2);
    sites = bomOf(run);
    expect(lineOf(sites, JITA, BAR)).toBeUndefined();
    expect(lineOf(sites, HOME, BAR)!.sources).toEqual([expect.objectContaining({ kind: 'coming', quantity: 100 })]);
    run = startStep(finishStep(run, 'in:1:2', 3), 'part', 4);
    expect(lineOf(bomOf(run), HOME, BAR)).toMatchObject({ need: 40, have: 40 });
  });

  it('按活动拆开：运走的按运到以后的用途分，每一列加起来不变；复制全部不扣已有的', () => {
    const both = [
      step('buy', 'buy', [], [flow(BAR, 100, JITA)], { cost: 500 }),
      haul(JITA, HOME, 'in', [[BAR, 100]]),
      step('goo', 'job', [flow(BAR, 33, HOME)], [flow(GOO, 5, HOME)], { job: { ...job(GOO)!, kind: 'reaction' } }),
      step('ship', 'job', [flow(GOO, 5, HOME), flow(BAR, 67, HOME)], [flow(SHIP, 1, HOME)], { job: job(SHIP) }),
    ];
    const sites = bomOf(runOf(both, { opening: [flow(BAR, 10, JITA)] }));
    const bought = lineOf(sites, JITA, BAR)!;
    const parts = splitLine(bought);
    expect(parts.map((part) => [part.activity, part.line.need])).toEqual([
      ['manufacturing', 67],
      ['reaction', 33],
    ]);
    expect(parts.reduce((sum, part) => sum + part.line.have, 0)).toBe(bought.have);
    expect(parts.reduce((sum, part) => sum + boughtHere(part.line)!.cost, 0)).toBeCloseTo(boughtHere(bought)!.cost);
    expect(splitLine(lineOf(sites, HOME, GOO)!)).toEqual([{ activity: 'manufacturing', line: lineOf(sites, HOME, GOO) }]);
    expect(everything(sites[0]!)).toEqual([{ typeID: BAR, quantity: 100 }]);
    // 在这里做出来的不用备
    expect(everything(sites[1]!)).toEqual([{ typeID: BAR, quantity: 100 }]);
  });

  it('没选运法时没有运输步骤，两边也都写清楚', () => {
    const sites = bomOf(runOf(steps.filter((entry) => entry.kind !== 'haul'), { links: [[JITA, HOME]] }));
    expect(lineOf(sites, HOME, BAR)).toMatchObject({ need: 100, missing: 0, sources: [{ kind: 'haul', from: JITA, quantity: 100 }] });
    expect(lineOf(sites, JITA, BAR)).toMatchObject({ need: 100, to: [{ place: HOME, quantity: 100 }] });
  });

  it('别处造出来运走的不算那里要备的；几处共用的存货不会算两遍', () => {
    const run = runOf(
      [
        step('goo', 'job', [flow(ORE, 10, REACT)], [flow(GOO, 8, REACT)], { job: job(GOO) }),
        haul(REACT, HOME, 'move', [[GOO, 8]]),
        step('ship', 'job', [flow(GOO, 8, HOME), flow(ORE, 10, HOME)], [flow(SHIP, 1, HOME)], { job: job(SHIP) }),
      ],
      { opening: [flow(ORE, 15, ANYWHERE)] },
    );
    const sites = bomOf(run);
    expect(lineOf(sites, REACT, GOO)).toBeUndefined();
    const ore = [lineOf(sites, REACT, ORE)!, lineOf(sites, HOME, ORE)!];
    expect(ore.reduce((sum, line) => sum + line.have, 0)).toBe(15);
    expect(ore.reduce((sum, line) => sum + line.missing, 0)).toBe(5);
  });

  it('复制成名称和数量两列', () => {
    expect(bomText([{ typeID: 1, quantity: 5 }, { typeID: 2, quantity: 7 }], (id) => `N${id}`)).toBe('N1\t5\nN2\t7');
  });
});

describe('自己造的不进复制的列表', () => {
  const COPY = 60;
  const typesIn = (site: BomSite) => [...outstanding(site), ...everything(site), ...purchases(site)].map((item) => item.typeID);
  const reaction = [
    step('buy', 'buy', [], [flow(ORE, 10, JITA)], { cost: 100 }),
    haul(JITA, REACT, 'in', [[ORE, 10]]),
    step('goo', 'job', [flow(ORE, 10, REACT)], [flow(GOO, 8, REACT)], { job: { ...job(GOO)!, kind: 'reaction' } }),
    haul(REACT, HOME, 'move', [[GOO, 8]]),
    step('ship', 'job', [flow(GOO, 8, HOME)], [flow(SHIP, 1, HOME)], { job: job(SHIP) }),
  ];

  it('别处造好运来的：照样显示来源，但不复制；钱只算原材料', () => {
    const sites = bomOf(runOf(reaction));
    expect(lineOf(sites, HOME, GOO)).toMatchObject({ need: 8, sources: [{ kind: 'haul', from: REACT, quantity: 8, made: 8 }] });
    expect(sites.flatMap(typesIn).filter((id) => id !== ORE)).toEqual([]);
    expect(sites.flatMap((site) => site.lines).reduce((sum, line) => sum + (boughtHere(line)?.cost ?? 0), 0)).toBe(100);
  });

  it('没选运法、转两次运输也一样', () => {
    const linked = bomOf(runOf(reaction.filter((entry) => entry.kind !== 'haul'), { links: [[JITA, REACT], [REACT, HOME]] }));
    expect(linked.flatMap(typesIn)).not.toContain(GOO);
    const twice = bomOf(runOf([...reaction.slice(0, 3), haul(REACT, JITA, 'move', [[GOO, 8]]), haul(JITA, HOME, 'in', [[GOO, 8]]), reaction[4]!]));
    expect(lineOf(twice, HOME, GOO)!.sources[0]!.made).toBeCloseTo(8);
    expect(twice.flatMap(typesIn)).not.toContain(GOO);
  });

  it('执行中：正在做的、做完等着运的、已经运到的都不复制', () => {
    let run = finishStep(finishStep(runOf(reaction), 'buy', 1), 'in:1:3', 2);
    for (const change of [
      (now: PlanRun) => startStep(now, 'goo', 3),
      (now: PlanRun) => finishStep(now, 'goo', 4),
      (now: PlanRun) => startStep(now, 'move:3:2', 5),
      (now: PlanRun) => finishStep(now, 'move:3:2', 6),
    ]) {
      run = change(run);
      expect(bomOf(run).flatMap(typesIn)).not.toContain(GOO);
    }
    expect(lineOf(bomOf(run), HOME, GOO)).toMatchObject({ have: 8, haveMade: 8 });
  });

  it('一部分精炼、一部分买的，只复制买的那部分；分组后加起来不变', () => {
    const mixed = [
      step('buy', 'buy', [], [flow(BAR, 40, JITA), flow(ORE, 10, JITA)], { cost: 500 }),
      step('melt', 'refine', [flow(ORE, 10, JITA)], [flow(BAR, 60, JITA)]),
      haul(JITA, HOME, 'in', [[BAR, 100]]),
      step('ship', 'job', [flow(BAR, 100, HOME)], [flow(SHIP, 1, HOME)], { job: job(SHIP) }),
    ];
    const sites = bomOf(runOf(mixed));
    expect(lineOf(sites, HOME, BAR)!.sources[0]).toMatchObject({ quantity: 100, made: 60 });
    expect(outstanding(sites.find((site) => site.place === HOME)!)).toEqual([{ typeID: BAR, quantity: 40 }]);
    expect(everything(sites.find((site) => site.place === HOME)!)).toEqual([{ typeID: BAR, quantity: 40 }]);
    expect(purchases(sites[0]!).find((item) => item.typeID === BAR)).toEqual({ typeID: BAR, quantity: 40 });
  });

  it('行星上产的和自己拷贝的图纸也算自己造；本来就有、计划不造的照常列', () => {
    const run = runOf(
      [
        step('pi', 'planet', [], [flow(GOO, 8, REACT)]),
        haul(REACT, HOME, 'move', [[GOO, 8]]),
        step('copy', 'job', [], [flow(COPY, 1, REACT)], { job: { ...job(COPY)!, kind: 'copying' } }),
        haul(REACT, HOME, 'copies', [[COPY, 1]]),
        step('ship', 'job', [flow(GOO, 8, HOME), flow(COPY, 1, HOME), flow(BAR, 5, HOME)], [flow(SHIP, 1, HOME)], { job: job(SHIP) }),
      ],
      { opening: [flow(BAR, 5, HOME)] },
    );
    const home = bomOf(run).find((site) => site.place === HOME)!;
    expect(outstanding(home)).toEqual([]);
    expect(everything(home)).toEqual([{ typeID: BAR, quantity: 5 }]);
  });
});
