import type { LogEvent, ParsedLog } from './types';

/** 一个角色（听者）的全部日志合并后的视图。 */
export interface CharacterLog {
  /** 稳定键：有角色 ID 用 `id:123`，否则 `name:某某`。 */
  key: string;
  id?: number;
  name?: string;
  files: FileSpan[];
  /** 按时间、文件内顺序排好；多个文件的事件已合并。 */
  events: LogEvent[];
  /** 首末事件时间（毫秒 UTC）；没有事件时为 undefined。 */
  start?: number;
  end?: number;
}

export interface FileSpan {
  fileName?: string;
  sessionStart?: number;
  start?: number;
  end?: number;
  events: number;
  unknownLines: number;
}

export interface MergedLogs {
  characters: CharacterLog[];
  /** 没有听者也没有文件名 ID 的未登录会话，已忽略。 */
  ignoredAnonymous: number;
  /** 内容完全相同、已按哈希去重的文件。 */
  duplicateFiles: string[];
  /** 同一角色的不同文件在时间上重叠（不会去重，只提示）。 */
  overlaps: { key: string; a: string; b: string }[];
  /** 所有文件里未识别 combat 行的合计（模板 → 次数）。 */
  unknown: Map<string, number>;
}

/** 事件加上所属角色键，用于跨角色的统一时间线。 */
export type TimelineEvent = LogEvent & { char: string };

/** 对事件序列做一个廉价哈希，用于判断两个文件是否内容相同。 */
export function fileSignature(log: ParsedLog): string {
  let h = 0x811c9dc5;
  const mix = (n: number) => {
    h ^= n | 0;
    h = Math.imul(h, 0x01000193);
  };
  for (const e of log.events) {
    mix(e.t / 1000);
    mix(e.amount ?? -1);
    mix(e.kind.length * 31 + e.kind.charCodeAt(0));
    mix(e.who?.name.length ?? 0);
  }
  const last = log.events[log.events.length - 1];
  return `${log.listenerId ?? log.listenerName ?? ''}|${log.events.length}|${log.events[0]?.t ?? 0}|${last?.t ?? 0}|${(h >>> 0).toString(16)}`;
}

export const characterKey = (log: Pick<ParsedLog, 'listenerId' | 'listenerName'>): string | undefined =>
  log.listenerId !== undefined ? `id:${log.listenerId}` : log.listenerName ? `name:${log.listenerName}` : undefined;

/**
 * 合并多个已解析的日志文件：按角色归并、丢弃未登录会话、去掉内容相同的重复上传。
 * 不做事件级去重（同一角色的不同文件不会重复记录同一事件）。
 */
export function mergeLogs(logs: ParsedLog[]): MergedLogs {
  const result: MergedLogs = { characters: [], ignoredAnonymous: 0, duplicateFiles: [], overlaps: [], unknown: new Map() };
  const seen = new Set<string>();
  const byKey = new Map<string, CharacterLog>();

  for (const log of logs) {
    const key = characterKey(log);
    if (!key) {
      result.ignoredAnonymous++;
      continue;
    }
    const sig = fileSignature(log);
    if (seen.has(sig)) {
      result.duplicateFiles.push(log.fileName ?? sig);
      continue;
    }
    seen.add(sig);

    let ch = byKey.get(key);
    if (!ch) {
      ch = { key, id: log.listenerId, files: [], events: [] };
      byKey.set(key, ch);
      result.characters.push(ch);
    }
    ch.name ??= log.listenerName;

    const first = log.events[0];
    const last = log.events[log.events.length - 1];
    const span: FileSpan = {
      fileName: log.fileName,
      sessionStart: log.sessionStart,
      start: first?.t,
      end: last?.t,
      events: log.events.length,
      unknownLines: [...log.unknown.values()].reduce((a, b) => a + b, 0),
    };
    for (const prev of ch.files) {
      if (prev.start !== undefined && prev.end !== undefined && span.start !== undefined && span.end !== undefined && span.start <= prev.end && prev.start <= span.end) {
        result.overlaps.push({ key, a: prev.fileName ?? '?', b: span.fileName ?? '?' });
      }
    }
    ch.files.push(span);
    // 先按文件顺序排好再整体排序：同一秒内保持各自文件内顺序（Array.sort 稳定）
    for (const e of log.events) ch.events.push(e);
    for (const [k, v] of log.unknown) result.unknown.set(k, (result.unknown.get(k) ?? 0) + v);
  }

  for (const ch of result.characters) {
    ch.files.sort((a, b) => (a.start ?? a.sessionStart ?? 0) - (b.start ?? b.sessionStart ?? 0));
    ch.events.sort((a, b) => a.t - b.t);
    ch.start = ch.events[0]?.t;
    ch.end = ch.events[ch.events.length - 1]?.t;
  }
  result.characters.sort((a, b) => (a.name ?? a.key).localeCompare(b.name ?? b.key));
  return result;
}

/** 全部角色的统一时间线：按时间排序，同一时刻按角色键、文件内顺序。 */
export function timeline(merged: MergedLogs): TimelineEvent[] {
  const out: TimelineEvent[] = [];
  for (const ch of merged.characters) for (const e of ch.events) out.push({ ...e, char: ch.key });
  return out.sort((a, b) => a.t - b.t || (a.char < b.char ? -1 : a.char > b.char ? 1 : 0) || a.seq - b.seq);
}
