import type { BattleUnit } from './analysis';
import { isSidelessInternal } from './engagement';
import { partyIdOf, partyKeyOf, type PartyKey } from './sides';
import type { BattleKill } from './types';
import { isEstimated } from './killValue';

/** 击毁报告在 zKillboard 上的页面 */
export const zkillKillUrl = (killmailID: number): string =>
  `https://zkillboard.com/kill/${killmailID}/`;

/** 角色、军团、联盟在本站情报页的路径（和情报模块的路由一致，同页打开） */
export const intelEntityPath = (
  category: 'character' | 'corporation' | 'alliance',
  id: number,
): string => (category === 'character' ? `/intel/${id}` : `/intel/${category}/${id}`);

/** 船型在 zKillboard 上的页面（没死过的船的图标用它） */
export const zkillShipUrl = (shipTypeID: number): string =>
  `https://zkillboard.com/ship/${shipTypeID}/`;

/** 联盟/军团键（a:123、c:456）对应的情报页路径 */
export const intelPartyPath = (party: PartyKey): string =>
  intelEntityPath(
    party.startsWith('a:') ? 'alliance' : party.startsWith('p:') ? 'character' : 'corporation',
    partyIdOf(party),
  );

export interface KillListRow {
  killmailID: number;
  time: string;
  solarSystemID: number;
  shipTypeID: number;
  /** 受害者所属的联盟（没有联盟用军团）；都没有时为空 */
  victimParty?: PartyKey;
  /** 受害者的飞行员、军团、联盟（有什么给什么，页面三者都显示） */
  victimCharacterID?: number;
  victimCorporationID?: number;
  victimAllianceID?: number;
  /** 受害者所在的拨；没有归属时为空 */
  sideId?: string;
  isk: number;
  /** `isk` 是按舰体均价估的 */
  estimated: boolean;
  points: number;
  url: string;
  /** 挂进这场战斗的内部击杀（内部战斗里的击杀不标） */
  internal: boolean;
}

/** 本级别里的击杀列表，按时间从早到晚；ISK 和点数取自 zKill */
export function buildKillList(
  kills: BattleKill[],
  assignment: ReadonlyMap<PartyKey, string>,
): KillListRow[] {
  return kills
    .map((kill) => {
      const victimParty = partyKeyOf(kill.victim);
      return {
        killmailID: kill.killmailID,
        time: kill.time,
        solarSystemID: kill.solarSystemID,
        shipTypeID: kill.victim.shipTypeID,
        victimParty,
        victimCharacterID: kill.victim.characterID,
        victimCorporationID: kill.victim.corporationID,
        victimAllianceID: kill.victim.allianceID,
        sideId: victimParty ? assignment.get(victimParty) : undefined,
        isk: kill.zkb?.totalValue ?? kill.iskValue,
        estimated: isEstimated(kill),
        points: kill.zkb?.points ?? 0,
        url: zkillKillUrl(kill.killmailID),
        internal: isSidelessInternal(kill),
      };
    })
    .sort((a, b) => Date.parse(a.time) - Date.parse(b.time) || a.killmailID - b.killmailID);
}

/** 一组击杀里 zKill 标出的"最近天体/空间站"，取出现最多的那个；都没有时为空 */
export function commonLocation(kills: BattleKill[]): number | undefined {
  const counts = new Map<number, number>();
  for (const kill of kills) {
    const id = kill.zkb?.locationID;
    if (id) counts.set(id, (counts.get(id) ?? 0) + 1);
  }
  let best: number | undefined;
  for (const [id, count] of counts) {
    if (
      best === undefined ||
      count > counts.get(best)! ||
      (count === counts.get(best) && id < best)
    ) {
      best = id;
    }
  }
  return best;
}

export interface ChildRow {
  id: number;
  level: BattleUnit['level'];
  startedAt: string;
  endedAt: string;
  systems: number[];
  kills: number;
  isk: number;
  /** `isk` 里有按舰体均价估的 */
  estimated: boolean;
  /** 下一级的数量（战斗里的遭遇数、行动里的战斗数时，给再下一级用；遭遇为 0） */
  children: number;
  /** 同一星系里有多处遭遇时，与该星系里第一处的直线距离（千米） */
  offsetKm?: number;
  /** zKill 标出的最近天体或空间站（常见的是行星/卫星）；没有时为空 */
  locationID?: number;
  /** 这一段里最早一封击毁报告在 zKillboard 上的页面 */
  url: string;
}

type Point = { x: number; y: number; z: number };

const median = (values: number[]) => {
  const sorted = [...values].sort((a, b) => a - b);
  return sorted[Math.floor(sorted.length / 2)] ?? 0;
};

/** 一段战斗里受害者位置的中位点；没有位置时为空 */
const centerOf = (unit: BattleUnit): Point | undefined => {
  const points = unit.kills.flatMap((kill) => (kill.position ? [kill.position] : []));
  if (!points.length) return undefined;
  return {
    x: median(points.map((p) => p.x)),
    y: median(points.map((p) => p.y)),
    z: median(points.map((p) => p.z)),
  };
};

/** 一级里包含的下一级：战斗里的遭遇、行动里的战斗，按时间从早到晚 */
export function buildChildList(unit: BattleUnit): ChildRow[] {
  const children = [...(unit.children ?? [])].sort(
    (a, b) => Date.parse(a.startedAt) - Date.parse(b.startedAt) || a.id - b.id,
  );
  const firstInSystem = new Map<number, Point | undefined>();
  const perSystem = new Map<number, number>();
  for (const child of children) {
    const system = child.systems[0];
    if (system !== undefined) perSystem.set(system, (perSystem.get(system) ?? 0) + 1);
  }
  return children.map((child) => {
    const system = child.systems[0];
    let offsetKm: number | undefined;
    if (child.level === 'engagement' && system !== undefined && (perSystem.get(system) ?? 0) > 1) {
      const here = centerOf(child);
      if (!firstInSystem.has(system)) {
        firstInSystem.set(system, here);
      } else {
        const base = firstInSystem.get(system);
        if (here && base) {
          offsetKm = Math.round(
            Math.hypot(here.x - base.x, here.y - base.y, here.z - base.z) / 1000,
          );
        }
      }
    }
    const first = child.kills[0];
    return {
      id: child.id,
      level: child.level,
      startedAt: child.startedAt,
      endedAt: child.endedAt,
      systems: child.systems,
      kills: child.kills.length,
      isk: child.kills.reduce((sum, kill) => sum + (kill.zkb?.totalValue ?? kill.iskValue), 0),
      estimated: child.kills.some(isEstimated),
      children: child.children?.length ?? 0,
      offsetKm,
      locationID: commonLocation(child.kills),
      url: zkillKillUrl(first?.killmailID ?? child.id),
    };
  });
}
