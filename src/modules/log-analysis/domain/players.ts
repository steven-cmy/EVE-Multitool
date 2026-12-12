import type { CharacterLog } from './merge';

/** 一个玩家（人头）：可含多个角色（多开），含未上传日志的小号也可以出现。 */
export interface Player {
  id: string;
  label: string;
  /** 角色键（见 CharacterLog.key）。 */
  characters: string[];
}

/**
 * 玩家分组：`groups` 把角色键映射到玩家 ID（用户手动合并多开），没映射的角色各成一个玩家。
 * 所有汇总口径按“事件→角色→玩家”算，换分组只需重算，不用重新解析。
 */
export function buildPlayers(characters: Pick<CharacterLog, 'key' | 'name'>[], groups: Record<string, string> = {}): Player[] {
  const players = new Map<string, Player>();
  for (const ch of characters) {
    const id = groups[ch.key] ?? ch.key;
    let p = players.get(id);
    if (!p) {
      p = { id, label: ch.name ?? ch.key, characters: [] };
      players.set(id, p);
    }
    p.characters.push(ch.key);
  }
  return [...players.values()];
}

/** 角色键 → 玩家 ID。 */
export function playerOf(players: Player[]): Map<string, string> {
  const map = new Map<string, string>();
  for (const p of players) for (const c of p.characters) map.set(c, p.id);
  return map;
}
