import { partyKeyOf, type PartyKey } from './sides';
import type { BattleKill } from './types';

/** 击毁报告在 zKillboard 上的页面 */
export const zkillKillUrl = (killmailID: number): string =>
  `https://zkillboard.com/kill/${killmailID}/`;

export interface KillListRow {
  killmailID: number;
  time: string;
  solarSystemID: number;
  shipTypeID: number;
  /** 受害者所属的联盟（没有联盟用军团）；都没有时为空 */
  victimParty?: PartyKey;
  /** 受害者所在的拨；没有归属时为空 */
  sideId?: string;
  isk: number;
  points: number;
  url: string;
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
        sideId: victimParty ? assignment.get(victimParty) : undefined,
        isk: kill.zkb?.totalValue ?? kill.iskValue,
        points: kill.zkb?.points ?? 0,
        url: zkillKillUrl(kill.killmailID),
      };
    })
    .sort((a, b) => Date.parse(a.time) - Date.parse(b.time) || a.killmailID - b.killmailID);
}
