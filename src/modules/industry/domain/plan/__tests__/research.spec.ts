import { describe, expect, it } from 'vitest';
import type { SdeBlueprint } from '@/core/sde/types';
import type { LibraryEntry } from '../library';
import { planResearch, type ResearchContext } from '../research';
import { resolvePlan } from '../resolve';
import { T, fakeBook, fakeEnv } from './world';

const activities = { research_material: { time: 105 }, research_time: { time: 105 } };
const blueprints = new Map([1100, 1101, 1102].map((id) => [id, { blueprintTypeID: id, activities } as unknown as SdeBlueprint]));
const cost = { costIndex: 0.05, costBonus: 1, facilityTax: 0, sccSurcharge: 0.04, alphaTax: 0, alpha: false };
const prices = new Map([[T.trit, 5], [T.pye, 10], [T.component, 100], [T.widget, 500]] as [number, number][]);
const context: ResearchContext = { blueprints, prices, adjustedPrices: prices, timeFactor: () => 1, cost: () => cost };
const entry = (blueprintTypeID: number, extra: Partial<LibraryEntry>): [number, LibraryEntry] => [
  blueprintTypeID,
  { blueprintTypeID, me: 0, te: 0, original: true, runs: 1, ownedRuns: 1, source: 'manual', ...extra } as LibraryEntry,
];
const planOf = (...library: [number, LibraryEntry][]) =>
  resolvePlan({ targets: [{ typeID: T.ship, quantity: 100 }], book: fakeBook(), env: fakeEnv(), overrides: {}, library: (id) => new Map(library).get(id) });

describe('计划里的蓝图研究', () => {
  it('列出还能研究的原版：省多少材料、多少流程回本；没记录的只数个数', () => {
    const { rows, assumed } = planResearch(planOf(entry(1102, { me: 4, te: 10 })), context);
    expect(rows).toHaveLength(1);
    const [ship] = rows;
    expect(ship).toMatchObject({ typeID: T.ship, runs: 100, me: 4, te: 10 });
    // ME4 → ME10：组件 288 → 270、部件 192 → 180、三钛 9600 → 9000
    expect(ship!.material!.saved).toBeCloseTo(18 * 100 + 12 * 500 + 600 * 5, 6);
    expect(ship!.material!.breakEvenRuns).toBeCloseTo((ship!.material!.fee / ship!.material!.saved) * 100, 6);
    expect(ship!.time!.savedSeconds).toBeCloseTo(600 * 100 * 0.1, 6);
    expect(assumed).toBe(2);
  });
  it('已经研究到顶的和拷贝不列', () => {
    expect(planResearch(planOf(entry(1102, { me: 10, te: 20 }), entry(1101, { original: false, runs: 500, ownedRuns: 500 })), context).rows).toEqual([]);
  });
  it('缺价格时不给省多少，也不说能回本', () => {
    const [ship] = planResearch(planOf(entry(1102, {})), { ...context, prices: new Map([[T.trit, 5]]) }).rows;
    expect(ship!.material!.saved).toBeNaN();
    expect(ship!.material!.breakEvenRuns).toBeNaN();
  });
});
