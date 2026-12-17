/** Battle Report 归一化模型。 */

import type { BattleKillmail } from '@/core/capabilities/kills/types';

export type { BattleKillmail, ZkbInfo } from '@/core/capabilities/kills/types';

export interface BattleKill extends BattleKillmail {
  /** 从 attackers 里去掉的 NPC 攻击者 */
  npcAttackers?: BattleKillmail['attackers'];
  iskValue: number;
  /** ISK 取自哪里；`estimate` 是按舰体均价估的 */
  valueSource?: KillValueSource;
}

export type KillValueSource = 'zkb' | 'items' | 'estimate' | 'none';

export interface BattleSide {
  key: string;
  name: string;
  allianceID?: number;
  corporationIDs: number[];
  kills: number;
  losses: number;
  iskLost: number;
  damageDone: number;
}

export interface BattleReport {
  id: string;
  name: string;
  startedAt?: string;
  endedAt?: string;
  kills: BattleKill[];
  sides: BattleSide[];
}
