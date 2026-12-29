/** 星门的牌子上放什么（纯函数）。对过游戏截图的和推断的分别写明，换版本后可以逐条核对 */
import { getImageUrl } from '@/core/images';
import type { MapSystem } from '@/shared/route/types';
import { displaySecurity, securityClass } from '@/shared/route/security';
import { bannerPath, FACTION_SIGNS } from '../../../../scripts/map-models/signs.mjs';
import type { SystemBody } from './systemBodies';
import type { SourceValues } from './sources';

/** 最近一小时到了多少算中等、多。CCP 没有公布，是我们自己定的 */
export const KILL_LEVELS = { mid: 5, high: 20 };
export const JUMP_LEVELS = { average: 20, high: 300 };

export const BOARD_SOURCES = [
  'kills',
  'jumps',
  'sovereignty',
  'incursions',
  'factionWarfare',
  'sovCampaigns',
] as const;
/** 没取到的是 undefined，对应的牌子空着 */
export type BoardData = Partial<Pick<SourceValues, (typeof BOARD_SOURCES)[number]>>;

export interface GateBoards {
  /**
   * 牌子的 `usage` → 图：`res:/` 开头的是客户端贴图，`https://` 开头的是图片，
   * 其余是打包好的图标的名字
   */
  signs: Record<number, string>;
  /** 有没有宣传海报 */
  posters: boolean;
}

type System = Pick<MapSystem, 'id' | 'security' | 'factionID'>;

/** 归谁：势力战争的占领方、主权的联盟、主权的势力、星系自己的势力 */
function ownerOf({ id, factionID }: System, { factionWarfare, sovereignty }: BoardData) {
  if (!factionWarfare || !sovereignty) return undefined;
  const occupier = factionWarfare.get(id)?.occupier;
  if (occupier) return { factionID: occupier };
  const sov = sovereignty.get(id);
  if (sov?.allianceID) return { allianceID: sov.allianceID };
  return { factionID: sov?.factionID || factionID };
}

/** 标志和竖旗；联盟没有竖旗 */
function flagsOf(owner: ReturnType<typeof ownerOf>): [logo?: string, banner?: string] {
  if (!owner) return [];
  if (owner.allianceID) {
    return [getImageUrl({ category: 'alliances', id: owner.allianceID, size: 128 })];
  }
  const signs = FACTION_SIGNS[owner.factionID ?? 0];
  return [signs?.logo, signs?.banner && bannerPath(signs.banner)];
}

/** 正在发生的，按顺序最多放两个；顺序是推断 */
function eventsOf(there: System, data: BoardData): string[] {
  const { id, security, factionID } = there;
  const war = data.factionWarfare?.get(id);
  const free = security <= 0 && !factionID && data.sovereignty;
  const events: string[] = [];
  if (data.incursions?.has(id)) events.push('ongoingincursion');
  // `vulnerable` 用警告的图是推断；`contested` 的 Tama 是普通的
  if (war) {
    events.push(`factional_warfare${war.contested === 'vulnerable' ? '_warning' : ''}`);
  }
  if (free && !data.sovereignty!.get(id)?.factionID && data.sovCampaigns) {
    events.push(`systemcontrol_contested${data.sovCampaigns.has(id) ? '_warning' : ''}`);
  }
  return events.slice(0, 2);
}

export function boardsOf(there: System, here: System, data: BoardData): GateBoards {
  const signs: Record<number, string | undefined> = {};
  const icon = (usage: number, name: string) => (signs[usage] = `stargate_${name}`);
  const [target, own] = [ownerOf(there, data), ownerOf(here, data)];
  [signs[5], signs[6]] = flagsOf(target);
  [signs[14], signs[15]] = flagsOf(own);

  const shown = Math.min(1, Math.max(0, displaySecurity(there.security))).toFixed(1);
  icon(8, `systemsecurity_${shown.replace('.', '_')}`);

  const row = data.kills?.get(there.id);
  const kills = data.kills && (row ? row.ships + row.pods : 0);
  const jumps = data.jumps && (data.jumps.get(there.id) ?? 0);
  const deadly = kills !== undefined && kills >= KILL_LEVELS.high;
  const busy = jumps !== undefined && jumps >= JUMP_LEVELS.high;
  if (kills !== undefined) {
    icon(9, `shipdeaths_${deadly ? 'high' : kills >= KILL_LEVELS.mid ? 'mid' : 'low'}`);
  }
  if (jumps !== undefined) {
    icon(10, `trafficlevels_${busy ? 'high' : jumps >= JUMP_LEVELS.average ? 'average' : 'low'}`);
  }
  eventsOf(there, data).forEach((name, i) => icon(11 + i, name));
  // 红色长条。“本星系是高安”是推断：高安去低安有，零安去零安没有，低安去低安没见过
  const leaving =
    securityClass(here.security) === 'high' && securityClass(there.security) !== 'high';
  if (leaving || deadly || busy) icon(13, 'travelwarning3');

  return {
    signs: Object.fromEntries(Object.entries(signs).filter(([, name]) => name)) as Record<
      number,
      string
    >,
    // 截图里两座有主权联盟的零安星门都没有海报；看的是星门所在的星系，是推断
    posters: !own?.allianceID,
  };
}

/** 一个星系里每座星门的牌子。`load` 是 SOURCES 里的加载函数，和星图共用缓存 */
export async function gateBoards(
  here: System,
  bodies: readonly SystemBody[],
  systems: ReadonlyMap<number, System>,
  load: { [K in (typeof BOARD_SOURCES)[number]]: () => Promise<SourceValues[K]> },
): Promise<Map<number, GateBoards>> {
  const values = await Promise.allSettled(BOARD_SOURCES.map((name) => load[name]()));
  const data = Object.fromEntries(
    values.flatMap((result, i) =>
      result.status === 'fulfilled' ? [[BOARD_SOURCES[i], result.value]] : [],
    ),
  ) as BoardData;
  return new Map(
    bodies.flatMap(({ id, destination }) => {
      const there = systems.get(destination?.systemID ?? 0);
      return there ? [[id, boardsOf(there, here, data)] as const] : [];
    }),
  );
}
