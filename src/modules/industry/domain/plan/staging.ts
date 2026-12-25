/**
 * 分批采购：不在一开始全部买齐，而是赶在用到之前买。
 *
 *  - 最晚什么时候买 = 用它的那一步开工的时间 − 路上的时间，再往前靠到最近的采购日（从开始算，每隔几天一次）；
 *  - 手上有的、别处送来的先给先开工的用，买来的给后面的，所以越晚用到的越晚买；
 *  - 一段路分几次运会多花运费时（一口价的合同、要多跳一趟）不拆，整批按最早用到的时间运；
 *  - 只改采购和从采购地点出发的运输什么时候做、分几次，总数量和总花费不变，也不会让任何任务晚开工。
 */
import { estimateLeg, legItemCost, type FreightInput, type PlanFreight } from './freight';
import { ANYWHERE, type Flow, type RunStep } from './run';

export interface StagingInput {
  /** 每隔几秒买一次 */
  every: number;
  now: number;
  freight: PlanFreight;
  freightInput: Pick<FreightInput, 'volumes' | 'materialPrices' | 'productPrices' | 'contexts'>;
  /** 没选运法的两地之间，东西直接能用 */
  links: readonly (readonly [number, number])[];
}

interface Batch {
  /** 离现在多少秒 */
  at: number;
  quantity: number;
}

const EPSILON = 1e-6;
const total = (list: readonly { quantity: number }[]) => list.reduce((sum, entry) => sum + entry.quantity, 0);

/**
 * 把 quantity 个分给各次需要。需要的比 quantity 多，说明还有别的来源，那些先给最早的用；
 * quantity 更多时，多出来的跟第一批走。除最后一批外都取整。
 */
export function allot(needs: readonly Batch[], quantity: number, dayOf: (at: number) => number): Batch[] {
  const sorted = [...needs].sort((a, b) => a.at - b.at);
  let spare = total(sorted) - quantity;
  const days = new Map<number, number>();
  for (const need of sorted) {
    const covered = Math.max(0, Math.min(spare, need.quantity));
    spare -= covered;
    const left = need.quantity - covered;
    if (left > EPSILON) days.set(dayOf(need.at), (days.get(dayOf(need.at)) ?? 0) + left);
  }
  if (!days.size) return [{ at: 0, quantity }];
  const result: Batch[] = [];
  let [wanted, given] = [Math.max(0, -spare), 0];
  const entries = [...days];
  entries.forEach(([at, amount], index) => {
    wanted += amount;
    const upTo = index === entries.length - 1 ? quantity : Math.min(quantity, Math.ceil(wanted - EPSILON));
    if (upTo - given > EPSILON) result.push({ at, quantity: upTo - given });
    given = Math.max(given, upTo);
  });
  return result;
}

export function stageBuys(steps: readonly RunStep[], input: StagingInput): RunStep[] {
  const { every, now, freight, freightInput, links } = input;
  const dayOf = (at: number) => Math.max(0, Math.floor(at / every + 1e-9) * every);
  const since = (at: number) => (at - now) / 1000;
  const legs = new Map(freight.legs.map((leg) => [leg.key, leg]));
  /** 从 place 直接拿 typeID 的各步，最晚什么时候要 */
  const needsOf = (list: readonly RunStep[], typeID: number, reach: (place: number) => boolean): Batch[] =>
    list.flatMap((step) => (step.kind === 'sell' ? [] : step.takes.filter((flow) => flow.typeID === typeID && reach(flow.place)).map((flow) => ({ at: since(step.start), quantity: flow.quantity }))));
  const part = (step: RunStep, index: number, at: number, seconds: number, rest: Partial<RunStep>): RunStep => ({
    ...step,
    ...rest,
    id: index === 0 ? step.id : `${step.id}#${index + 1}`,
    start: now + Math.round(at * 1000),
    end: now + Math.round((at + seconds) * 1000),
  });

  const hauled = steps.flatMap((step): RunStep[] => {
    const leg = step.kind === 'haul' ? legs.get(step.leg!.key) : undefined;
    // 要等精炼好才能出发的不动
    if (!leg || leg.kind !== 'in' || step.start > now) return [step];
    const lead = leg.estimate.seconds ?? 0;
    const days = new Map<number, Map<number, number>>();
    for (const flow of step.gives) {
      const needs = needsOf(steps, flow.typeID, (place) => place === leg.to).map((need) => ({ ...need, at: need.at - lead }));
      for (const batch of allot(needs, flow.quantity, dayOf)) days.set(batch.at, (days.get(batch.at) ?? new Map<number, number>()).set(flow.typeID, batch.quantity));
    }
    const batches = [...days].sort(([a], [b]) => a - b).map(([at, items]) => {
      const load = { volume: 0, value: 0 };
      for (const [typeID, quantity] of items) {
        load.volume += quantity * (freightInput.volumes.get(typeID) ?? Number.NaN);
        load.value += quantity * (freightInput.materialPrices.get(typeID) ?? Number.NaN);
      }
      return { at, items, load, estimate: estimateLeg(leg.settings, leg.settings.mode, load, freightInput.contexts.get(leg.key) ?? {}) };
    });
    const split = batches.reduce((sum, batch) => sum + batch.estimate.cost, 0);
    if (batches.length === 1 || !(split <= leg.estimate.cost + 0.01)) return [part(step, 0, batches[0]!.at, lead, {})];
    return batches.map(({ at, items, load, estimate }, index) => {
      const costs = [...items].map(([typeID, quantity]) => legItemCost(leg, typeID, quantity, freightInput));
      const flows = (place: number): Flow[] => [...items].map(([typeID, quantity]) => ({ typeID, quantity, place }));
      const cost = costs.reduce((sum, value) => sum + value, 0);
      const collateral = step.leg!.collateral === undefined ? undefined : step.leg!.collateral * (load.value / leg.load.value);
      return part(step, index, at, Math.min(lead, estimate.seconds ?? lead), {
        takes: flows(leg.from),
        gives: flows(leg.to).map((flow, item) => ({ ...flow, cost: Number.isFinite(costs[item]!) ? costs[item] : undefined })),
        cost: Number.isFinite(cost) ? cost : undefined,
        leg: { ...step.leg!, collateral: Number.isFinite(collateral) ? collateral : undefined },
      });
    });
  });

  return hauled.flatMap((step): RunStep[] => {
    if (step.kind !== 'buy' || step.self) return [step];
    const flow = step.gives[0]!;
    const reach = (place: number) => flow.place === ANYWHERE || place === flow.place || links.some(([from, to]) => from === flow.place && to === place);
    if (step.asset) {
      // 原版赶在第一个用它的任务之前买
      const first = Math.min(...hauled.filter((entry) => entry.job?.original && entry.job.blueprintTypeID === flow.typeID).map((entry) => since(entry.start)));
      return [Number.isFinite(first) ? part(step, 0, dayOf(first), 0, {}) : step];
    }
    const unit = step.cost === undefined ? undefined : step.cost / flow.quantity;
    return allot(needsOf(hauled, flow.typeID, reach), flow.quantity, dayOf).map((batch, index) =>
      part(step, index, batch.at, 0, { gives: [{ ...flow, quantity: batch.quantity }], cost: unit === undefined ? undefined : unit * batch.quantity }),
    );
  });
}
