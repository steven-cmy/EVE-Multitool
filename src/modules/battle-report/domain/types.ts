/** Battle Report 归一化模型。 */

import type { BattleKillmail } from '@/core/capabilities/kills/types';

export type { BattleKillmail, ZkbInfo } from '@/core/capabilities/kills/types';

export interface BattleKill extends BattleKillmail {
  iskValue: number;
}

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
