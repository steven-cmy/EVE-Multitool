import type { BattleLevel } from './analysis';
import type { BattleEdits } from './battleEdits';
import { emptyEdits } from './battleEdits';
import { withoutInternalMarks } from './engagement';
import type { PartyKey } from './sides';
import type { BattleKill, BattleKillmail } from './types';

/** 保存快照里存的页面状态（后端原样保管，不解释） */
export interface ShareState {
  v: 1;
  /** 保存时地址栏的查询参数（去掉 share、bm、bs、ba） */
  query: Record<string, string>;
  level: BattleLevel;
  selectedId?: number;
  edits: BattleEdits;
  /** 手动改过的阵营归属：单元键 → [参与方, 阵营] 列表 */
  manual: [string, [PartyKey, string][]][];
  ourSideId: string;
}

export const SHARE_PARAMS = ['share', 'bm', 'bs', 'ba'] as const;

export function serializeState(input: {
  query: Record<string, unknown>;
  level: BattleLevel;
  selectedId: number | undefined;
  edits: BattleEdits;
  manual: ReadonlyMap<string, ReadonlyMap<PartyKey, string>>;
  ourSideId: string;
}): ShareState {
  const query: Record<string, string> = {};
  for (const [key, value] of Object.entries(input.query)) {
    if ((SHARE_PARAMS as readonly string[]).includes(key)) continue;
    if (typeof value === 'string') query[key] = value;
  }
  return {
    v: 1,
    query,
    level: input.level,
    selectedId: input.selectedId,
    edits: {
      merges: input.edits.merges.map((group) => [...group]),
      splits: [...input.edits.splits],
      adds: [...input.edits.adds],
    },
    manual: [...input.manual].map(([key, assignment]) => [key, [...assignment]]),
    ourSideId: input.ourSideId,
  };
}

const isIdList = (value: unknown): value is number[] =>
  Array.isArray(value) && value.every((id) => Number.isSafeInteger(id) && (id as number) > 0);

const LEVELS: BattleLevel[] = ['engagement', 'battle', 'operation'];

/** 读回快照里的状态；格式不对返回 `undefined` */
export function parseState(raw: unknown): ShareState | undefined {
  if (!raw || typeof raw !== 'object') return undefined;
  const value = raw as Record<string, unknown>;
  if (value.v !== 1) return undefined;
  const query: Record<string, string> = {};
  if (value.query && typeof value.query === 'object') {
    for (const [key, item] of Object.entries(value.query)) {
      if (typeof item === 'string') query[key] = item;
    }
  }
  const level = LEVELS.includes(value.level as BattleLevel)
    ? (value.level as BattleLevel)
    : 'battle';
  const edits = emptyEdits();
  const rawEdits = value.edits as Partial<Record<keyof BattleEdits, unknown>> | undefined;
  if (rawEdits && Array.isArray(rawEdits.merges)) {
    edits.merges = rawEdits.merges.filter(isIdList).filter((group) => group.length >= 2);
  }
  if (rawEdits && isIdList(rawEdits.splits)) edits.splits = rawEdits.splits;
  if (rawEdits && isIdList(rawEdits.adds)) edits.adds = rawEdits.adds;
  const manual: ShareState['manual'] = [];
  if (Array.isArray(value.manual)) {
    for (const entry of value.manual) {
      if (!Array.isArray(entry) || typeof entry[0] !== 'string' || !Array.isArray(entry[1]))
        continue;
      const pairs = (entry[1] as unknown[]).filter(
        (pair): pair is [string, string] =>
          Array.isArray(pair) && typeof pair[0] === 'string' && typeof pair[1] === 'string',
      );
      manual.push([entry[0], pairs as [PartyKey, string][]]);
    }
  }
  return {
    v: 1,
    query,
    level,
    selectedId: Number.isSafeInteger(value.selectedId) ? (value.selectedId as number) : undefined,
    edits,
    manual,
    ourSideId: typeof value.ourSideId === 'string' ? value.ourSideId : 'side-1',
  };
}

export const manualFromState = (state: ShareState): Map<string, Map<PartyKey, string>> =>
  new Map(state.manual.map(([key, pairs]) => [key, new Map(pairs)]));

/** 当前页面里用到的全部击杀，按 ID 去重 */
export function collectKills(
  ...lists: (readonly BattleKillmail[] | undefined)[]
): BattleKillmail[] {
  const byID = new Map<number, BattleKillmail>();
  for (const list of lists) {
    for (const kill of list ?? [])
      byID.set(kill.killmailID, withoutInternalMarks(kill as BattleKill));
  }
  return [...byID.values()];
}
