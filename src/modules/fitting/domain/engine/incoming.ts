import { beacon, calculate, post_load } from '@eveshipfit/dogma-engine';
import type { Fit, ProjectedBuff } from '@eveshipfit/dogma-engine';
import { expandEffects, hardcodedBuffs } from '../environments';
import { linkBuffs } from '../boosts';
import type { LinkBoost } from '../scenario';

/** 送进引擎的外部影响（主线程已经把关掉的去掉、把技能换成具体等级） */
export interface IncomingRequest {
  links?: Pick<LinkBoost, 'link' | 'strength' | 'mindlink'>[];
  /** 提供指挥加成的装配 */
  fits?: { fit: Fit; skills: Record<number, number> }[];
  /** 天象等环境效果的 typeID */
  environment?: number[];
}

const slotKey = (item: Fit['items'][number]): string =>
  `${item.slot.type}:${'index' in item.slot ? item.slot.index : ''}`;

/** post_load 会按默认效果重设状态；用传入的槽位状态覆盖回去 */
export function restoreStates(settled: Fit, source: Fit): Fit {
  const wanted = new Map(source.items.map((item) => [slotKey(item), item.state]));
  return {
    ...settled,
    items: settled.items.map((item) => {
      const state = wanted.get(slotKey(item));
      return state ? { ...item, state } : item;
    }),
  };
}

/** 一套装配开着的指挥脉冲波给出的加成（它自己身上的外部加成不算，和 PyFa 一致） */
export function boosterBuffs(fit: Fit, skills: Record<number, number>): ProjectedBuff[] {
  const own = { ...fit };
  delete own.incoming;
  const settled = post_load({ ...own, character: { skills } });
  const source = restoreStates(settled, fit);
  return (
    calculate({
      ...source,
      items: source.items.filter((item) => item.state !== 'offline'),
    }).outgoing?.buffs ?? []
  );
}

/** 汇总所有外部影响，加到要计算的装配上；没有时原样返回（引擎不接受值为 undefined 的字段） */
export function applyIncoming(target: Fit, request: IncomingRequest | undefined): Fit {
  if (!request) {
    return target;
  }
  const beacons = (request.environment ?? []).map((typeID) => beacon(typeID));
  const buffs = [
    ...beacons.flatMap((entry) => entry.buffs ?? []),
    ...(request.environment ?? []).flatMap(hardcodedBuffs),
    ...(request.links ?? []).flatMap(linkBuffs),
    ...(request.fits ?? []).flatMap(({ fit, skills }) => boosterBuffs(fit, skills)),
  ];
  const effects = expandEffects(beacons.flatMap((entry) => entry.effects ?? []));
  return buffs.length > 0 || effects.length > 0
    ? { ...target, incoming: { buffs, effects } }
    : target;
}
