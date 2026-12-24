import { keepKinds, type LegKind } from '@/shared/route/legKinds';
import { legKey, type RouteLeg } from '@/shared/route/mixedRoute';
import type { FastestStep } from '@/shared/route/fastest';
import type { RouteOffer } from '@/shared/route/routePlan';

/** 可以改的那部分路线：起点、途经点、终点，每一段的走法，和自己挑过的跳跃站 */
export interface RouteDraft {
  stops: readonly number[];
  kinds: readonly LegKind[];
  picks: ReadonlyMap<string, readonly number[]>;
  /** legKey → 多等几分钟：跳跃段每一跳之前（冷却结束后）各一个，过门段出发前一个 */
  holds?: ReadonlyMap<string, readonly number[]>;
}

/** 跳跃段的一部分单独成段时，中途每一站照旧 */
const keepStations = (picks: Map<string, readonly number[]>, systems: readonly number[]) => {
  if (systems.length > 2)
    picks.set(legKey(systems[0]!, systems[systems.length - 1]!), systems.slice(1, -1));
};

/** 改过的那一段不再多等，其他段照旧 */
const dropHold = (draft: RouteDraft, leg: number) => {
  if (!draft.holds) return undefined;
  const holds = new Map(draft.holds);
  holds.delete(legKey(draft.stops[leg]!, draft.stops[leg + 1]!));
  return holds;
};

export const setKind = (draft: RouteDraft, leg: number, kind: LegKind): RouteDraft => ({
  ...draft,
  holds: dropHold(draft, leg),
  kinds: draft.kinds.map((old, index) => (index === leg ? kind : old)),
});

/** 跳跃段里从第 at 站到下一站改成过门；两头成为途经点 */
export function hopByGate(
  draft: RouteDraft,
  legs: readonly RouteLeg[],
  leg: number,
  at: number,
): RouteDraft {
  const { systems } = legs[leg]!;
  const [here, next] = [systems[at]!, systems[at + 1]!];
  const [first, last] = [at === 0, at + 2 === systems.length];
  const picks = new Map(draft.picks);
  keepStations(picks, systems.slice(0, at + 1));
  keepStations(picks, systems.slice(at + 1));
  return {
    stops: [
      ...draft.stops.slice(0, leg + 1),
      ...(first ? [] : [here]),
      ...(last ? [] : [next]),
      ...draft.stops.slice(leg + 1),
    ],
    kinds: [
      ...draft.kinds.slice(0, leg),
      ...(first ? [] : ['jump' as const]),
      'gate',
      ...(last ? [] : ['jump' as const]),
      ...draft.kinds.slice(leg + 1),
    ],
    picks,
    holds: dropHold(draft, leg),
  };
}

/** 到了第 leg 段的第 at 站以后，先过门到 target，再按原来的走法继续；在终点时把路线延长到 target */
export function gateFrom(
  draft: RouteDraft,
  legs: readonly RouteLeg[],
  leg: number,
  at: number,
  target: number,
): RouteDraft {
  const { systems } = legs[leg]!;
  const { stops, kinds } = draft;
  const picks = new Map(draft.picks);
  if (at > 0 && at < systems.length - 1) {
    keepStations(picks, systems.slice(0, at + 1));
    return {
      stops: [...stops.slice(0, leg + 1), systems[at]!, target, ...stops.slice(leg + 1)],
      kinds: [...kinds.slice(0, leg), 'jump', 'gate', ...kinds.slice(leg)],
      picks,
      holds: dropHold(draft, leg),
    };
  }
  const next = at === 0 ? leg : leg + 1;
  return {
    stops: [...stops.slice(0, next + 1), target, ...stops.slice(next + 1)],
    kinds: [...kinds.slice(0, next), 'gate', ...kinds.slice(next)],
    picks,
    holds: draft.holds,
  };
}

/** 这一站前后都是跳跃时，换站要同时够得到的前后两站 */
export function swapEnds(
  legs: readonly RouteLeg[],
  leg: number,
  at: number,
): [before: number, after: number] | undefined {
  const here = legs[leg];
  if (here?.kind !== 'jump' || at < 1 || here.failed) return undefined;
  const after =
    at < here.systems.length - 1
      ? here.systems[at + 1]
      : legs[leg + 1]?.kind === 'jump'
        ? legs[leg + 1]!.systems[1]
        : undefined;
  return after ? [here.systems[at - 1]!, after] : undefined;
}

/** 把一站换成 id，其他站不动；换的是途经点时，途经点跟着换 */
export function swapStation(
  draft: RouteDraft,
  legs: readonly RouteLeg[],
  leg: number,
  at: number,
  id: number,
): RouteDraft {
  const here = legs[leg]!.systems;
  const picks = new Map(draft.picks);
  const holds = dropHold(draft, leg);
  if (at < here.length - 1) {
    picks.set(
      legKey(here[0]!, here[here.length - 1]!),
      here.slice(1, -1).map((old, index) => (index === at - 1 ? id : old)),
    );
    return { ...draft, picks, holds };
  }
  keepStations(picks, [...here.slice(0, -1), id]);
  keepStations(picks, [id, ...legs[leg + 1]!.systems.slice(1)]);
  return {
    ...draft,
    stops: draft.stops.map((old, index) => (index === leg + 1 ? id : old)),
    picks,
    holds,
  };
}

/**
 * 自动找到的路线：连着的过门、连着的跳跃各成一段，途中每一站和多等的时间都定下来。
 * auto 是自动加的途经点；再找一次时不算用户的要求。
 */
export function foundDraft(
  wanted: readonly number[],
  steps: readonly FastestStep[],
): { draft: RouteDraft; auto: number[] } {
  const stops = [wanted[0]!];
  const kinds: LegKind[] = [];
  const picks = new Map<string, readonly number[]>();
  const holds = new Map<string, readonly number[]>();
  const auto: number[] = [];
  let next = 1;
  let here = wanted[0]!;
  let route = [here];
  let waits: number[] = [];
  steps.forEach((step, index) => {
    route.push(step.to);
    waits.push(step.hold);
    here = step.to;
    const reached = here === wanted[next];
    // 过门段中途要多等时，从那里另起一段
    const after = steps[index + 1];
    if (!reached && after?.kind === step.kind && !(after.kind === 'gate' && after.hold)) return;
    if (reached) next++;
    else auto.push(here);
    const key = legKey(route[0]!, here);
    keepStations(picks, route);
    const kept = step.kind === 'jump' ? waits : waits.slice(0, 1);
    if (kept.some((wait) => wait > 0)) holds.set(key, kept);
    stops.push(here);
    kinds.push(step.kind);
    route = [here];
    waits = [];
  });
  return { draft: { stops, kinds, picks, holds }, auto };
}

/** 多等的时间写进地址栏：每段之间用 _，每一跳之间用逗号，单位秒 */
export const holdsText = (stops: readonly number[], holds: RouteDraft['holds']): string => {
  const rows = stops
    .slice(1)
    .map((to, index) =>
      (holds?.get(legKey(stops[index]!, to)) ?? []).map((wait) => Math.round(wait * 60)),
    );
  return rows.some((row) => row.some(Boolean)) ? rows.map((row) => row.join()).join('_') : '';
};
export function parseHolds(text: string, stops: readonly number[]): Map<string, number[]> {
  const rows = text ? text.split('_') : [];
  const out = new Map<string, number[]>();
  if (rows.length !== stops.length - 1) return out;
  rows.forEach((row, index) => {
    const waits = row.split(',').map((seconds) => Number(seconds) / 60);
    if (row && waits.every((wait) => wait >= 0 && wait <= 600))
      out.set(legKey(stops[index]!, stops[index + 1]!), waits);
  });
  return out;
}

/** 途经点在别处改过以后，走法跟着星系走 */
export const kindsFor = (draft: RouteDraft, stops: readonly number[]): LegKind[] =>
  keepKinds(draft.stops, draft.kinds, stops);

/**
 * 生产计划的物流能收的路线：全程过门，全程跳跃，或者跳到终点附近、最后一段过门（终点跳不进去时）。
 * 别的混合走法它表示不了，返回 undefined。
 */
export function plainOffer(
  legs: readonly RouteLeg[],
  canLand: (id: number) => boolean,
  /** 跳跃段自动选的站和默认算法不同，要把每一站都带上 */
  everyStation: boolean,
): Pick<RouteOffer, 'tab' | 'from' | 'to' | 'via'> | undefined {
  if (!legs.length || legs.some((leg) => leg.failed)) return undefined;
  const from = legs[0]!.from;
  const goal = legs[legs.length - 1]!.to;
  if (legs.every((leg) => leg.kind === 'gate'))
    return {
      tab: 'route',
      from,
      to: goal,
      via: legs.flatMap((leg) => (leg.picked ? leg.systems : [from, leg.to]).slice(1)).slice(0, -1),
    };
  const walks = legs[legs.length - 1]!.kind === 'gate';
  if (walks && canLand(goal)) return undefined;
  const jumps = walks ? legs.slice(0, -1) : legs;
  if (jumps.some((leg) => leg.kind === 'gate')) return undefined;
  const stations = jumps.flatMap((leg) => leg.systems.slice(1));
  return {
    tab: 'jump',
    from,
    to: jumps[jumps.length - 1]!.to,
    via:
      everyStation || jumps.some((leg) => leg.picked)
        ? stations.slice(0, -1)
        : jumps.slice(1).map((leg) => leg.from),
  };
}
