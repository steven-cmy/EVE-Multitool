/** Battle Report 归一化模型。 */

import type { BattleKillmail } from '@/core/capabilities/kills/types';

export type { BattleKillmail, ZkbInfo } from '@/core/capabilities/kills/types';

/** 参战的一方；`party` 只在内部战斗里有，盖过按联盟/军团推出的归属键 */
type Participant<T> = T & { party?: string };

export interface BattleKill extends BattleKillmail {
  /** 只有建筑动手、记给建筑所属一方的击杀：不按 NPC 击杀算 */
  byStructure?: boolean;
  /** 这封在内部战斗里：分方、统计时和普通击杀一样算 */
  internalBattle?: boolean;
  /** 内部战斗里每个飞行员各算一方：分方时不按一起出手合并 */
  perPilot?: boolean;
  victim: Participant<BattleKillmail['victim']>;
  attackers: Participant<BattleKillmail['attackers'][number]>[];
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
