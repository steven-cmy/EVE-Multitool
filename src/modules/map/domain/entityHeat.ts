/**
 * 某个角色、军团或联盟的击杀热度：把它在时间窗口内的击杀和损失按星系汇总。
 * 数据来自本站击杀库（后端 `/v1/kills/entity`），后端不可用时拿不到。
 */
import type { BattleKillmail } from '@/core/capabilities/kills/types';
import { killsCoverage, loadOwnKills, type EntityRef } from '@/modules/intel/domain/api';
import { killedBy, type Field } from '@/modules/intel/domain/stats';

export const ENTITY_WINDOWS = [7, 30, 90] as const;
export type EntityWindow = (typeof ENTITY_WINDOWS)[number];

export interface EntitySystem {
  kills: number;
  losses: number;
}

export interface EntityHeat {
  systems: ReadonlyMap<number, EntitySystem>;
  /** 后端单次上限或覆盖范围不足，结果不完整 */
  incomplete: boolean;
}

/** 纯函数：按星系数击杀（该实体出手）和损失（该实体是受害者）；同一封击杀不会重复计 */
export function aggregateEntityHeat(
  kills: BattleKillmail[],
  ref: EntityRef,
): ReadonlyMap<number, EntitySystem> {
  const field = `${ref.kind}ID` as Field;
  const map = new Map<number, EntitySystem>();
  const seen = new Set<number>();
  for (const kill of kills) {
    if (seen.has(kill.killmailID)) continue;
    seen.add(kill.killmailID);
    const row = map.get(kill.solarSystemID) ?? { kills: 0, losses: 0 };
    if (kill.victim[field] === ref.id) row.losses++;
    else if (killedBy(kill, ref.id, field)) row.kills++;
    else continue;
    map.set(kill.solarSystemID, row);
  }
  return map;
}

const DAY_MS = 86_400_000;
/** 和后端缓存的节奏一致，同一实体同一窗口短时间内不重复拉 */
const TTL_MS = 5 * 60_000;
const cache = new Map<string, { at: number; value: Promise<EntityHeat> }>();

export function loadEntityHeat(ref: EntityRef, days: EntityWindow): Promise<EntityHeat> {
  const key = `${ref.kind}:${ref.id}:${days}`;
  const hit = cache.get(key);
  if (hit && Date.now() - hit.at < TTL_MS) return hit.value;
  const value = (async () => {
    const coverage = await killsCoverage();
    if (!coverage) throw new Error('no backend');
    const wanted = coverage.toMs - days * DAY_MS;
    const range = { fromMs: Math.max(coverage.fromMs, wanted), toMs: coverage.toMs };
    const sample = await loadOwnKills(ref.kind, ref.id, range);
    if (!sample) throw new Error('no data');
    return {
      systems: aggregateEntityHeat(sample.kills, ref),
      incomplete: sample.truncated || range.fromMs > wanted,
    };
  })().catch((error) => {
    cache.delete(key);
    throw error;
  });
  cache.set(key, { at: Date.now(), value });
  return value;
}
