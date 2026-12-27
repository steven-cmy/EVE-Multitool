import type { CorpHistoryEntry } from './api';

/**
 * 军团进出（EveWho）的纯函数：日期解析、仍在职过滤、从雇佣记录找来源/去向军团。
 * 后端 `/v1/intel/corporation/{id}/moves` 和前端直连 EveWho 的备用路径共用这里的规则。
 */

export const MOVE_LIMIT = 50;

export interface CorpMove {
  id: number;
  start: string;
  end?: string;
}

/** `2026/12/18 11:49`（UTC）→ `2026-12-18T11:49:00Z`；读不懂返回 `undefined` */
export function parseEveWhoDate(text: string | null | undefined): string | undefined {
  const match = /^\s*(\d{4})\/(\d{2})\/(\d{2}) (\d{2}):(\d{2})/.exec(text ?? '');
  if (!match) return undefined;
  const iso = `${match[1]}-${match[2]}-${match[3]}T${match[4]}:${match[5]}:00Z`;
  const at = new Date(iso);
  return Number.isNaN(at.getTime()) || at.toISOString().slice(0, 16) !== iso.slice(0, 16)
    ? undefined
    : iso;
}

interface EveWhoRow {
  id?: unknown;
  start_date?: unknown;
  end_date?: unknown;
}

/** EveWho 一页的 `characters`；有结束时间但读不懂的行丢掉，免得把已离开的人当成在职 */
export function eveWhoMoves(body: unknown): CorpMove[] {
  const rows = (body as { characters?: EveWhoRow[] } | undefined)?.characters;
  if (!Array.isArray(rows)) throw new Error('unreadable EveWho response');
  const list: CorpMove[] = [];
  for (const row of rows) {
    const id = Number(row.id);
    const start = parseEveWhoDate(typeof row.start_date === 'string' ? row.start_date : undefined);
    if (!Number.isSafeInteger(id) || id <= 0 || !start) continue;
    const hasEnd = typeof row.end_date === 'string' && row.end_date.trim() !== '';
    const end = hasEnd ? parseEveWhoDate(row.end_date as string) : undefined;
    if (hasEnd && !end) continue;
    list.push(end ? { id, start, end } : { id, start });
  }
  return list;
}

/** 最近加入且仍在职的：`end` 为空，按加入时间从新到旧 */
export const stillHere = (list: CorpMove[], limit = MOVE_LIMIT): CorpMove[] =>
  list
    .filter((move) => !move.end)
    .sort((a, b) => b.start.localeCompare(a.start) || a.id - b.id)
    .slice(0, limit);

/** 最近离开的：必须有 `end`，按离开时间从新到旧 */
export const gone = (list: CorpMove[], limit = MOVE_LIMIT): CorpMove[] =>
  list
    .filter((move) => move.end)
    .sort((a, b) => b.end!.localeCompare(a.end!) || a.id - b.id)
    .slice(0, limit);

export interface Context {
  /** 加入本军团之前所在的军团 */
  from?: number;
  /** 离开本军团之后去的军团 */
  to?: number;
}

/**
 * 在雇佣记录里找这一段（军团相同、开始时间最接近 `start`），前一段是来源，后一段是去向。
 * 找不到这个军团的记录时返回空。
 */
export function historyContext(
  history: CorpHistoryEntry[],
  corporation: number,
  start: string,
): Context {
  const sorted = [...history].sort((a, b) => a.record_id - b.record_id);
  const at = Date.parse(start);
  let best = -1;
  let gap = Infinity;
  sorted.forEach((entry, index) => {
    if (entry.corporation_id !== corporation) return;
    const distance = Math.abs(Date.parse(entry.start_date) - at);
    if (distance < gap) {
      gap = distance;
      best = index;
    }
  });
  if (best < 0) return {};
  return { from: sorted[best - 1]?.corporation_id, to: sorted[best + 1]?.corporation_id };
}

/** 军团加入现在这个联盟的时间；最新一条记录不是这个联盟时（ESI 两个接口还没同步）不给 */
export function allianceSince(
  history: { alliance_id?: number; record_id: number; start_date: string }[],
  alliance: number | undefined,
): string | undefined {
  if (!alliance || !history.length) return undefined;
  const latest = history.reduce((a, b) => (b.record_id > a.record_id ? b : a));
  return latest.alliance_id === alliance ? latest.start_date : undefined;
}
