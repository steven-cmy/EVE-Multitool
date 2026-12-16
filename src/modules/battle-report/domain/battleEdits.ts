import type { BattleUnit } from './analysis';
import { isNpcOnly } from './engagement';
import type { UnitLink } from './battle';
import type { BattleKill } from './types';

/** 玩家对战斗列表的手动调整：拆开某些战斗，再把若干战斗合并 */
export interface BattleEdits {
  /** 每一组里的战斗合并成一场 */
  merges: number[][];
  /** 拆成遭遇的战斗 */
  splits: number[];
}

export const emptyEdits = (): BattleEdits => ({ merges: [], splits: [] });

export const hasEdits = (edits: BattleEdits): boolean =>
  edits.merges.length > 0 || edits.splits.length > 0;

const time = (kill: BattleKill) => Date.parse(kill.time);

function mergeUnits(units: BattleUnit[]): BattleUnit {
  const sorted = [...units].sort(
    (a, b) => Date.parse(a.startedAt) - Date.parse(b.startedAt) || a.id - b.id,
  );
  const byID = new Map<number, BattleKill>();
  for (const unit of sorted) for (const kill of unit.kills) byID.set(kill.killmailID, kill);
  const kills = [...byID.values()].sort((a, b) => time(a) - time(b) || a.killmailID - b.killmailID);
  const children = new Map<number, BattleUnit>();
  for (const unit of sorted) {
    for (const child of unit.children ?? [unit]) children.set(child.id, child);
  }
  const systems: number[] = [];
  for (const kill of kills)
    if (!systems.includes(kill.solarSystemID)) systems.push(kill.solarSystemID);
  const links: UnitLink[] = sorted.flatMap((unit) => unit.links ?? []);
  for (let i = 1; i < sorted.length; i += 1) {
    const before = sorted[i - 1]!;
    const after = sorted[i]!;
    const first = (unit: BattleUnit) => (unit.children?.[0] ?? unit).id;
    links.push({
      from: first(before),
      to: first(after),
      kind: 'manual',
      confidence: 'high',
      overlap: 0,
      gapMs: Math.max(0, Date.parse(after.startedAt) - Date.parse(before.endedAt)),
    });
  }
  return {
    id: sorted[0]!.id,
    level: 'battle',
    systems,
    startedAt: sorted[0]!.startedAt,
    endedAt: new Date(Math.max(...sorted.map((unit) => Date.parse(unit.endedAt)))).toISOString(),
    kills,
    children: [...children.values()],
    links,
    merged: sorted.map((unit) => unit.id),
  };
}

/** 先拆开，再合并；不认识的 ID 忽略，只剩一场的合并组不处理；结果按开始时间排序 */
export function applyBattleEdits(battles: BattleUnit[], edits: BattleEdits): BattleUnit[] {
  if (!hasEdits(edits)) return battles;
  const split = new Set(edits.splits);
  let list: BattleUnit[] = battles.flatMap((battle) =>
    split.has(battle.id) && battle.children?.length && !isNpcOnly(battle.kills)
      ? battle.children.map((child) => ({
          ...child,
          level: 'battle' as const,
          splitFrom: battle.id,
        }))
      : [battle],
  );
  for (const group of edits.merges) {
    const ids = new Set(group);
    const picked = list.filter((unit) => ids.has(unit.id) && !isNpcOnly(unit.kills));
    if (picked.length < 2) continue;
    const merged = mergeUnits(picked);
    list = [...list.filter((unit) => !picked.includes(unit)), merged];
  }
  return list.sort((a, b) => Date.parse(a.startedAt) - Date.parse(b.startedAt) || a.id - b.id);
}

/** URL 参数：bm = 合并组（组内 ID 用 . 连接，组之间用 ~ 连接），bs = 拆开的 ID（用 . 连接） */
export function editsToQuery(edits: BattleEdits): { bm?: string; bs?: string } {
  const out: { bm?: string; bs?: string } = {};
  if (edits.merges.length) out.bm = edits.merges.map((group) => group.join('.')).join('~');
  if (edits.splits.length) out.bs = edits.splits.join('.');
  return out;
}

const parseIDs = (text: string): number[] =>
  text
    .split('.')
    .map((part) => Number(part))
    .filter((value) => Number.isInteger(value) && value > 0);

export function editsFromQuery(bm: unknown, bs: unknown): BattleEdits {
  const merges =
    typeof bm === 'string' && bm
      ? bm
          .split('~')
          .map(parseIDs)
          .filter((group) => group.length >= 2)
      : [];
  const splits = typeof bs === 'string' && bs ? parseIDs(bs) : [];
  return { merges, splits };
}
