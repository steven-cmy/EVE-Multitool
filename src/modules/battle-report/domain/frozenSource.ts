import { killSource, type KillWindowSource } from '@/core/capabilities/kills';
import type { BattleKillmail } from '@/core/capabilities/kills/types';
import type { ZkillQuery } from '@/core/capabilities/kills/zkill';
import type { KillSource } from './discover';

/** 战报取数用的数据源：实时的，或者保存快照里冻结的那一批击杀 */
export type BattleSource = KillSource &
  Pick<KillWindowSource, 'zkbPending' | 'zkbProgress' | 'zkbSlow' | 'refillZkb' | 'retryZkb' | 'resetZkb'>;

const involves = (
  kill: BattleKillmail,
  type: ZkillQuery['entity']['type'],
  id: number,
): boolean => {
  const key =
    type === 'allianceID'
      ? 'allianceID'
      : type === 'corporationID'
        ? 'corporationID'
        : 'characterID';
  return kill.victim[key] === id || kill.attackers.some((attacker) => attacker[key] === id);
};

const matches = (kill: BattleKillmail, entity: ZkillQuery['entity']): boolean => {
  switch (entity.type) {
    case 'killID':
      return kill.killmailID === entity.id;
    case 'systemID':
      return kill.solarSystemID === entity.id;
    case 'allianceID':
    case 'corporationID':
    case 'characterID':
      return involves(kill, entity.type, entity.id);
    default:
      return false;
  }
};

/**
 * 冻结的数据源：只在给定的这批击杀里按实体和时间过滤，不访问后端也不访问 zKill，
 * 也没有要补 zkb 的击杀。保存快照打开时用它重算，结果就和保存时一样。
 */
export function createFrozenKillSource(kills: BattleKillmail[]): BattleSource {
  const newestFirst = (list: BattleKillmail[]) =>
    [...list].sort(
      (a, b) => Date.parse(b.time) - Date.parse(a.time) || b.killmailID - a.killmailID,
    );
  return {
    zkbPending: () => 0,
    zkbProgress: () => ({ done: 0, total: 0 }),
    zkbSlow: async () => undefined,
    refillZkb: async () => [],
    retryZkb: async () => undefined,
    resetZkb: () => undefined,
    async getKillmails(query) {
      if (query.entity.type === 'killID') {
        const found = kills.find((kill) => kill.killmailID === query.entity.id);
        return found ? [found] : [];
      }
      // 窗口查询都走 getWindow；这里只给直接调用的人一页
      if (query.page !== undefined && query.page > 1) return [];
      return newestFirst(kills.filter((kill) => matches(kill, query.entity))).slice(0, 200);
    },
    async getWindow(entity, fromMs, toMs) {
      return newestFirst(
        kills.filter((kill) => {
          const at = Date.parse(kill.time);
          return at >= fromMs && at <= toMs && matches(kill, entity);
        }),
      );
    },
  };
}

let frozen: BattleSource | undefined;

/** 切到冻结的数据源；传 `undefined` 回到实时的 */
export const setFrozenKills = (kills: BattleKillmail[] | undefined): void => {
  frozen = kills ? createFrozenKillSource(kills) : undefined;
};

export const isFrozen = (): boolean => frozen !== undefined;

/** 战报页面统一用它取击杀：没冻结时就是全站的击杀源 */
export const battleSource: BattleSource = {
  zkbPending: () => (frozen ?? killSource).zkbPending(),
  zkbProgress: () => (frozen ?? killSource).zkbProgress(),
  zkbSlow: () => (frozen ?? killSource).zkbSlow(),
  refillZkb: () => (frozen ?? killSource).refillZkb(),
  retryZkb: () => (frozen ?? killSource).retryZkb(),
  resetZkb: () => (frozen ?? killSource).resetZkb(),
  getKillmails: (query) => (frozen ?? killSource).getKillmails(query),
  getWindow: (entity, fromMs, toMs) =>
    frozen
      ? frozen.getWindow!(entity, fromMs, toMs)
      : (killSource.getWindow?.(entity, fromMs, toMs) ?? Promise.resolve(undefined)),
};
