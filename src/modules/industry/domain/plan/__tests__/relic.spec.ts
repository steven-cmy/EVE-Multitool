import { describe, expect, it } from 'vitest';
import type { SdeBlueprint } from '@/core/sde/types';
import { inventionTotalCost, planInvention } from '../chain';
import { inventionCandidates, inventionResolvers } from '../optimize';
import { buildRecipeBook } from '../recipes';
import { resolvePlan } from '../resolve';
import { shoppingLines } from '../shopping';
import { T, fakeEnv, fakeParams } from './world';

const HULL = 29984;
const HULL_BLUEPRINT = 29985;
const INTACT = 30754;
const WRECKED = 30755;
const relic = (typeID: number, probability: number, quantity: number) => ({
  blueprintTypeID: typeID,
  activities: { invention: { time: 3600, materials: [{ typeID: T.coreA, quantity: 3 }], products: [{ typeID: HULL_BLUEPRINT, probability, quantity }], skills: [] } },
});
const table = [
  relic(WRECKED, 0.14, 3),
  relic(INTACT, 0.26, 20),
  { blueprintTypeID: HULL_BLUEPRINT, maxProductionLimit: 1, activities: { manufacturing: { time: 600, materials: [{ typeID: T.trit, quantity: 100 }], products: [{ typeID: HULL, quantity: 1 }] } } },
] as unknown as SdeBlueprint[];
const book = buildRecipeBook({ blueprints: table, rigProductOf: () => undefined, groupOf: (id) => (id === INTACT || id === WRECKED ? 971 : undefined), englishNameOf: () => '' });
const source = book.get(HULL)!.invention!;
const params = fakeParams();
const env = fakeEnv({ adjustedPrices: new Map([...params.adjustedPrices, [INTACT, 10_000_000], [WRECKED, 1_000_000]]) });
const prices = new Map([[T.trit, 5], [T.coreA, 100_000], [INTACT, 9_000_000], [WRECKED, 500_000]] as [number, number][]);
const priceOf = (typeID: number) => prices.get(typeID);

describe('T3：古文物算进计划', () => {
  it('同一种蓝图的几种古文物都留着，成功率高的在前', () => {
    expect(source).toMatchObject({ relic: true, t1BlueprintTypeID: INTACT });
    expect(source.relics?.map((entry) => entry.t1BlueprintTypeID)).toEqual([INTACT, WRECKED]);
  });
  it('每次尝试按市场价买一个古文物，不算拷贝；没有价格就说缺', () => {
    const use = planInvention(env, source, { t1: 'copy' }, 1);
    expect(use).toMatchObject({ copyFee: 0, copySeconds: 0 });
    // 任务费按产物的材料算，和古文物自己的调整价无关
    const other = fakeEnv({ adjustedPrices: new Map([...params.adjustedPrices, [INTACT, 1]]) });
    expect(use.jobFee).toBeGreaterThan(0);
    expect(planInvention(other, source, { t1: 'copy' }, 1).jobFee).toBeCloseTo(use.jobFee, 6);
    const total = inventionTotalCost(use, priceOf);
    expect(total.materials).toBeCloseTo((9_000_000 + 300_000) * use.attempts, 2);
    expect(inventionTotalCost(use, (typeID) => (typeID === INTACT ? undefined : prices.get(typeID))).missing).toEqual([INTACT]);
    // 换一个角色重算同一个任务，古文物不会重复算
    expect(planInvention(env, use.source, use.option, 1).datacores).toEqual(use.datacores);
  });
  it('手填价格时按手填的，指定哪种就用哪种', () => {
    const use = planInvention(env, source, { t1: 'buy', t1Price: 2_000_000, relic: WRECKED }, 1);
    expect(use.source.t1BlueprintTypeID).toBe(WRECKED);
    expect(inventionTotalCost(use, priceOf).materials).toBeCloseTo((2_000_000 + 300_000) * use.attempts, 2);
  });
  it('没指定时每种古文物都比，不出现拷贝和买蓝图拷贝', () => {
    expect(inventionCandidates(book.get(HULL)!, undefined, []).map((entry) => entry.option?.relic)).toEqual([INTACT, WRECKED]);
    expect(inventionCandidates(book.get(HULL)!, { t2: 'invent', t1: 'auto', decryptor: 'none', relic: WRECKED }, []).map((entry) => entry.option?.relic)).toEqual([WRECKED]);
  });
  it('别的材料缺价格时，仍按古文物和任务的钱挑最便宜的', () => {
    const pick = (table: Map<number, number>) => inventionResolvers({ book, env, prices: table, objective: 'minCost' }).inventionOption(HULL, 1)?.relic;
    expect(pick(prices)).toBe(WRECKED);
    expect(pick(new Map([...prices].filter(([typeID]) => typeID !== T.trit)))).toBe(WRECKED);
  });
  it('采购清单有古文物，任务里没有拷贝', () => {
    const plan = resolvePlan({ targets: [{ typeID: HULL, quantity: 20 }], book, env, overrides: {}, inventionOption: () => ({ t1: 'copy', relic: INTACT }) });
    expect(plan.jobs.map((job) => job.kind)).not.toContain('copying');
    const line = shoppingLines(plan, prices).find((entry) => entry.typeID === INTACT);
    expect(line).toMatchObject({ quantity: Math.ceil(plan.inventions[0]!.attempts), unitPrice: 9_000_000 });
  });
});
