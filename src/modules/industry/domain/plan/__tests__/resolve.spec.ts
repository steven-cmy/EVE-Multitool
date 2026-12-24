import { describe, expect, it } from 'vitest';
import { materialQuantity } from '../../manufacturing';
import { planJobs } from '../jobs';
import { resolvePlan } from '../resolve';
import { T, fakeBook, fakeEnv } from './world';

const base = () => ({ book: fakeBook(), env: fakeEnv(), overrides: {} });

describe('resolvePlan', () => {
  it('全买：目标本身就是唯一的叶子，没有任务', () => {
    const plan = resolvePlan({ ...base(), targets: [{ typeID: T.ship, quantity: 10 }], overrides: { [T.ship]: 'buy' } });
    expect(plan.leaves).toEqual(new Map([[T.ship, 10]]));
    expect(plan.jobs).toHaveLength(0);
    expect(plan.totalSeconds).toBe(0);
  });

  it('全造：同一中间品合并需求后一次性取整（不是每个父节点各取整一次）', () => {
    const plan = resolvePlan({ ...base(), targets: [{ typeID: T.ship, quantity: 10 }] });
    // Ship ×10，ME10：Component 10×3×0.9 = 27；Widget 10×2×0.9 = 18
    const ship = plan.nodes.get(T.ship)!;
    expect(ship.materials.find((m) => m.typeID === T.component)!.quantity).toBe(27);
    const widget = plan.nodes.get(T.widget)!;
    expect(widget.demand).toBe(18);
    expect(widget.runs).toBe(18);
    // Widget 每流程 1 Component：max(18, ceil(18×1×0.9 = 16.2)) = 18
    expect(widget.materials.find((m) => m.typeID === T.component)!.quantity).toBe(18);
    // Component 总需求 27 + 18 = 45：每流程产 25 → 合并 2 个流程，产出 50，剩余 5
    const component = plan.nodes.get(T.component)!;
    expect(component.demand).toBe(45);
    expect(component.runs).toBe(2);
    expect(component.produced).toBe(50);
    expect(component.surplus).toBe(5);
    // 各自取整会是 ceil(27/25) + ceil(18/25) = 3 个流程
    expect(Math.ceil(27 / 25) + Math.ceil(18 / 25)).toBe(3);
    expect(plan.order[0]).toBe(T.ship);
    expect(plan.order.indexOf(T.component)).toBeGreaterThan(plan.order.indexOf(T.widget));
  });

  it('叶子的买入数 = 各个造的任务材料之和', () => {
    const plan = resolvePlan({ ...base(), targets: [{ typeID: T.ship, quantity: 10 }] });
    // Trit：Ship 10×100×0.9 = 900；Widget 18×2×0.9 = 32.4 → 33；Component 2 流程 ×4×0.9 = 7.2 → 8，但每流程至少 1 → max(2, 8) = 8
    expect(plan.leaves.get(T.trit)).toBe(900 + 33 + 8);
    expect(plan.leaves.get(T.pye)).toBe(Math.max(2, Math.ceil(2 * 2 * 0.9)));
  });

  it('单个物品标成买：其下层不再展开', () => {
    const plan = resolvePlan({
      ...base(),
      targets: [{ typeID: T.ship, quantity: 10 }],
      overrides: { [T.widget]: 'buy' },
    });
    expect(plan.nodes.get(T.widget)!.method).toBe('buy');
    expect(plan.leaves.get(T.widget)).toBe(18);
    expect(plan.nodes.get(T.component)!.demand).toBe(27);
  });

  it('无配方的物品强制买，即使选了造', () => {
    const plan = resolvePlan({ ...base(), targets: [{ typeID: T.trit, quantity: 5 }], overrides: { [T.trit]: 'build' } });
    expect(plan.nodes.get(T.trit)!.method).toBe('buy');
  });

  it('成环：闭环处改成买并给 warning', () => {
    const book = fakeBook();
    // Component 需要 Ship（环：Ship → Component → Ship）
    book.get(T.component)!.materials.push({ typeID: T.ship, quantity: 1 });
    const plan = resolvePlan({ ...base(), book, targets: [{ typeID: T.ship, quantity: 1 }] });
    expect(plan.warnings.some((w) => w.kind === 'cycle')).toBe(true);
    expect([...plan.nodes.values()].every((node) => Number.isFinite(node.demand))).toBe(true);
    // 环上被强制买的是闭环的那个节点（Component），Ship 仍然造
    expect(plan.nodes.get(T.ship)!.method).toBe('build');
    expect(plan.nodes.get(T.component)!.method).toBe('buy');
  });

  it('深度上限：过深的节点改成买', () => {
    const plan = resolvePlan({ ...base(), targets: [{ typeID: T.ship, quantity: 1 }], maxDepth: 0 });
    expect(plan.warnings.some((w) => w.kind === 'depth')).toBe(true);
    expect(plan.nodes.get(T.widget)!.method).toBe('buy');
  });

  it('多个目标合并，同一目标累加', () => {
    const plan = resolvePlan({
      ...base(),
      targets: [
        { typeID: T.widget, quantity: 5 },
        { typeID: T.widget, quantity: 5 },
        { typeID: T.component, quantity: 10 },
      ],
    });
    expect(plan.targets).toEqual([
      { typeID: T.widget, quantity: 10 },
      { typeID: T.component, quantity: 10 },
    ]);
    // Component 目标 10 + Widget 需要的 10 流程 ×1×0.9 → max(10, 9) = 10
    expect(plan.nodes.get(T.component)!.demand).toBe(20);
  });

  it('反应展开：反应 → 制造，反应在高安给 warning', () => {
    const plan = resolvePlan({ ...base(), targets: [{ typeID: T.booster, quantity: 30 }] });
    const polymer = plan.nodes.get(T.polymer)!;
    expect(polymer.method).toBe('build');
    expect(polymer.demand).toBe(30); // Booster 30 流程，每流程 1 Polymer（ME10：max(30, ceil(27)) = 30）
    expect(polymer.runs).toBe(1);
    expect(polymer.surplus).toBe(70);
    expect(polymer.me).toBe(0);
    expect(plan.leaves.get(T.gas)).toBe(Math.max(1, Math.ceil(1 * 50)));
    const blocked = resolvePlan({
      ...base(),
      env: fakeEnv({ reaction: { ...fakeEnvReaction(), blocked: true } }),
      targets: [{ typeID: T.booster, quantity: 30 }],
    });
    expect(blocked.warnings.some((w) => w.kind === 'reactionBlocked')).toBe(true);
  });

  it('T2：发明链——张数 = 任务数，期望尝试 = 张数 ÷ 成功率，ME/TE 取发明产出', () => {
    const plan = resolvePlan({ ...base(), targets: [{ typeID: T.frigate, quantity: 25 }] });
    const node = plan.nodes.get(T.frigate)!;
    expect(node.origin).toBe('invented');
    expect(node.me).toBe(2);
    expect(node.te).toBe(4);
    const use = node.invention!;
    // 成功率 = 0.3 × (1 + 5/40 + (5+5)/30)
    expect(use.probability).toBeCloseTo(0.3 * (1 + 5 / 40 + 10 / 30), 10);
    expect(use.bpcRuns).toBe(10);
    // 25 个流程、每张 BPC 10 流程 → 3 个任务（9 + 8 + 8）= 3 张 BPC
    expect(node.jobPlan!.jobs.map((job) => job.runs)).toEqual([9, 8, 8]);
    expect(use.bpcCount).toBe(3);
    expect(use.attempts).toBeCloseTo(3 / use.probability, 10);
    // 材料按任务各自取整，ME2：9 流程 ×1000×0.98 = 8820；8 流程 = 7840
    expect(node.materials.find((m) => m.typeID === T.trit)!.quantity).toBe(8820 + 7840 + 7840);
    expect(plan.inventions).toHaveLength(1);
    expect(plan.jobs.filter((job) => job.kind === 'invention')).toHaveLength(1);
    expect(plan.jobs.filter((job) => job.kind === 'copying')).toHaveLength(1);
  });

  it('T2：流程数不超过一张 BPC 时只要 1 张', () => {
    const plan = resolvePlan({ ...base(), targets: [{ typeID: T.frigate, quantity: 7 }] });
    expect(plan.nodes.get(T.frigate)!.invention!.bpcCount).toBe(1);
  });

  it('关键路径：下层先完工，再做自己的最长任务；总工作时间是各任务之和', () => {
    const plan = resolvePlan({ ...base(), targets: [{ typeID: T.ship, quantity: 1 }] });
    const ship = plan.nodes.get(T.ship)!;
    const widget = plan.nodes.get(T.widget)!;
    const component = plan.nodes.get(T.component)!;
    expect(component.finishSeconds).toBe(component.jobPlan!.longestSeconds);
    expect(widget.finishSeconds).toBe(component.finishSeconds + widget.jobPlan!.longestSeconds);
    expect(ship.finishSeconds).toBe(widget.finishSeconds + ship.jobPlan!.longestSeconds);
    expect(plan.criticalSeconds).toBe(ship.finishSeconds);
    expect(plan.totalSeconds).toBe(plan.jobs.reduce((sum, job) => sum + job.seconds, 0));
  });

  it('自产的原料：不进采购清单、按手填单价计，要等多久另外记，不算任务小时', () => {
    const plan = resolvePlan({
      ...base(),
      targets: [{ typeID: T.component, quantity: 25 }],
      selfSources: { [T.trit]: { unitCost: 1, perHour: 1000 } },
    });
    const trit = plan.nodes.get(T.trit)!;
    expect(trit.self).toBeDefined();
    expect(trit.seconds).toBe(Math.round((trit.demand / 1000) * 3600));
    expect(plan.totalSeconds).toBe(plan.jobs.reduce((sum, job) => sum + job.seconds, 0));
  });
});

describe('planJobs 拆分取整', () => {
  it('超过流程上限时拆成多个任务，各任务材料各自取整后相加', () => {
    const env = fakeEnv();
    const recipe = fakeBook().get(T.component)!;
    const plan = planJobs(env, recipe, 10, 10, 20, 4);
    expect(plan.jobs.map((job) => job.runs)).toEqual([4, 3, 3]);
    const per = (runs: number) => materialQuantity(4, runs, 10, 1);
    expect(per(4)).toBe(15); // 4×4×0.9 = 14.4 → 15
    expect(plan.materials.find((m) => m.typeID === T.trit)!.quantity).toBe(per(4) + per(3) + per(3));
    // 合并成一个任务取整会少用：10×4×0.9 = 36
    expect(per(10)).toBe(36);
    expect(plan.materials.find((m) => m.typeID === T.trit)!.quantity).toBeGreaterThan(per(10));
    expect(plan.limit).toBe('blueprint');
  });
});

const fakeEnvReaction = () => ({
  structureTime: 1,
  rigs: [],
  security: 'null' as const,
  costIndex: 0.03,
  facilityTax: 0.025,
  blocked: false,
});
