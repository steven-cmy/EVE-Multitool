import type { Tagged } from './pairing';
import type { EventKind, EwarType } from './types';

/**
 * 控制/压制区间。日志对点、断跃、ECM 只有逐周期的“尝试”行，中和/吸取也是逐周期行，都没有“结束”行，
 * 所以把同一来源的连续事件合并：相邻事件间隔不超过 `gapMs`（默认 5 秒）就算同一段。
 * 区间长度只是估算（首个到最后一个事件之间），不含最后一个周期的尾巴。
 */
export type ControlType = EwarType | 'neut' | 'nos';

export interface ControlInterval {
  /** 被影响/施加的角色键（日志所有者）。 */
  char: string;
  /** in = 我方被控/被压制；out = 我方施加。 */
  dir: 'in' | 'out';
  type: ControlType;
  /** 对方（来源或目标）的名字。 */
  other: string;
  start: number;
  end: number;
  count: number;
  /** 中和/吸取在这段里的总能量（GJ）。 */
  gj: number;
}

const MAP: Partial<Record<EventKind, { dir: 'in' | 'out'; type: ControlType | 'ewar' }>> = {
  ewarIn: { dir: 'in', type: 'ewar' },
  ewarOut: { dir: 'out', type: 'ewar' },
  neutIn: { dir: 'in', type: 'neut' },
  neutOut: { dir: 'out', type: 'neut' },
  nosIn: { dir: 'in', type: 'nos' },
  nosOut: { dir: 'out', type: 'nos' },
};

export function controlIntervals(events: Tagged[], gapMs = 5000): ControlInterval[] {
  const open = new Map<string, ControlInterval>();
  const out: ControlInterval[] = [];
  const ordered = [...events].sort((a, b) => a.event.t - b.event.t || a.event.seq - b.event.seq);
  for (const { char, event: e } of ordered) {
    const m = MAP[e.kind];
    if (!m) continue;
    const type: ControlType | undefined = m.type === 'ewar' ? e.ewar : m.type;
    if (!type) continue;
    const other = e.who?.name ?? '?';
    const key = `${char}|${m.dir}|${type}|${other}`;
    const cur = open.get(key);
    const gj = m.type === 'ewar' ? 0 : (e.amount ?? 0);
    if (cur && e.t - cur.end <= gapMs) {
      cur.end = e.t;
      cur.count++;
      cur.gj += gj;
    } else {
      if (cur) out.push(cur);
      open.set(key, { char, dir: m.dir, type, other, start: e.t, end: e.t, count: 1, gj });
    }
  }
  out.push(...open.values());
  return out.sort((a, b) => a.start - b.start);
}

/** 把区间按（角色、方向、类型）合并成总覆盖时长（不同来源的区间重叠部分只算一次，毫秒）。 */
export function coverageMs(intervals: ControlInterval[]): Map<string, number> {
  const groups = new Map<string, [number, number][]>();
  for (const i of intervals) {
    const k = `${i.char}|${i.dir}|${i.type}`;
    let g = groups.get(k);
    if (!g) groups.set(k, (g = []));
    g.push([i.start, i.end]);
  }
  const out = new Map<string, number>();
  for (const [k, spans] of groups) {
    spans.sort((a, b) => a[0] - b[0]);
    let total = 0;
    let [s, e] = spans[0];
    for (const [a, b] of spans.slice(1)) {
      if (a <= e) e = Math.max(e, b);
      else {
        total += e - s;
        [s, e] = [a, b];
      }
    }
    total += e - s;
    out.set(k, total);
  }
  return out;
}
