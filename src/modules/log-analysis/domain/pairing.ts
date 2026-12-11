import type { CharacterLog } from './merge';
import type { EventKind, LogEvent } from './types';

/**
 * 多人合并的核心：同一事件在“给出方”和“收到方”两份日志里各记一次，要配成一对，
 * 汇总时只算一次（给出方为准）。只有我方内部的交互有双方视角（远程维修/电容、中和/吸取、误伤）；
 * 敌人打我方不重复。
 *
 * 日志里很多名字只有舰船（`Augoror ↹`），没有飞行员名，所以不能靠名字配：
 * 以 (类别, 层, 数值) 为键，模块名双方都有时要一致，时间容差默认 ±2 秒（两端各自取整到秒），
 * 在候选里一对一贪心（时间差小的优先）。双方都带飞行员名时，名字必须对得上上传者。
 */

type Cls = 'rep' | 'cap' | 'neut' | 'nos' | 'dmg';
type Dir = 'give' | 'recv';

const CLASS: Partial<Record<EventKind, [Cls, Dir]>> = {
  repOut: ['rep', 'give'],
  repIn: ['rep', 'recv'],
  capOut: ['cap', 'give'],
  capIn: ['cap', 'recv'],
  neutOut: ['neut', 'give'],
  neutIn: ['neut', 'recv'],
  nosOut: ['nos', 'give'],
  nosIn: ['nos', 'recv'],
  dmgOut: ['dmg', 'give'],
  dmgIn: ['dmg', 'recv'],
};

export interface Tagged {
  char: string;
  event: LogEvent;
}

export interface PairedEvent {
  giver: string;
  receiver: string;
  giverEvent: LogEvent;
  receiverEvent: LogEvent;
  /** 校正时钟偏移后的时间差（收到方减给出方，毫秒）。 */
  deltaMs: number;
  /** 这一对有其它同样合理的候选，可能配错。 */
  ambiguous: boolean;
}

export interface Anomaly extends Tagged {
  side: 'giver' | 'receiver';
  /** 对方是已上传的角色，且日志时间覆盖了这一刻，却配不上：时间偏移、解析失败或数值不一致。 */
  counterparty: string;
}

export interface ClockOffset {
  /** 给出方角色键与收到方角色键。 */
  giver: string;
  receiver: string;
  /** 收到方时钟减给出方时钟（毫秒）。 */
  offsetMs: number;
  samples: number;
}

export interface PairingResult {
  paired: PairedEvent[];
  /** 只有给出方日志：收到方没传，量计入给出方。 */
  giverOnly: Tagged[];
  /** 只有收到方日志：给出方没传，量计入并标“下限/来自收到方视角”。 */
  receiverOnly: Tagged[];
  anomalies: Anomaly[];
  offsets: ClockOffset[];
}

export interface PairingOptions {
  toleranceMs?: number;
  /** 估算时钟偏移时搜索的最大范围。 */
  searchMs?: number;
}

const norm = (s: string | undefined) => s?.normalize('NFKC').trim().toLowerCase();

/** 对方的飞行员名；只有舰船名（`Ship ↹`）时没有。 */
const pilotName = (e: LogEvent): string | undefined => {
  const w = e.who;
  if (!w || w.speech) return undefined;
  if (w.ship && w.name === w.ship) return undefined;
  return w.name;
};

const keyOf = (cls: Cls, e: LogEvent) => `${cls}|${e.layer ?? ''}|${e.amount ?? ''}`;

interface Item extends Tagged {
  cls: Cls;
  key: string;
  used: boolean;
}

/** 二分：第一个 t >= x 的下标。 */
function lowerBound(arr: Item[], x: number): number {
  let lo = 0;
  let hi = arr.length;
  while (lo < hi) {
    const mid = (lo + hi) >> 1;
    if (arr[mid].event.t < x) lo = mid + 1;
    else hi = mid;
  }
  return lo;
}

export function pairEvents(characters: CharacterLog[], opts: PairingOptions = {}): PairingResult {
  const tol = opts.toleranceMs ?? 2000;
  const search = opts.searchMs ?? 30_000;
  const nameToChar = new Map<string, string>();
  const span = new Map<string, [number, number]>();
  for (const c of characters) {
    const n = norm(c.name);
    if (n) nameToChar.set(n, c.key);
    if (c.start !== undefined && c.end !== undefined) span.set(c.key, [c.start, c.end]);
  }

  const gives = new Map<string, Item[]>();
  const recvs: Item[] = [];
  const allGives: Item[] = [];
  for (const c of characters) {
    for (const e of c.events) {
      const cd = CLASS[e.kind];
      if (!cd) continue;
      const [cls, dir] = cd;
      // 伤害只在对方是已上传角色时才可能是我方内部误伤，否则是敌人，不参与配对
      if (cls === 'dmg') {
        const n = norm(pilotName(e));
        if (!n || !nameToChar.has(n)) continue;
      }
      const item: Item = { char: c.key, event: e, cls, key: keyOf(cls, e), used: false };
      if (dir === 'give') {
        allGives.push(item);
        const arr = gives.get(item.key);
        if (arr) arr.push(item);
        else gives.set(item.key, [item]);
      } else recvs.push(item);
    }
  }
  for (const arr of gives.values()) arr.sort((a, b) => a.event.t - b.event.t);

  const compatible = (g: Item, r: Item): boolean => {
    if (g.char === r.char) return false;
    const gm = g.event.module;
    const rm = r.event.module;
    // 伤害的 module 是武器，rep 等是模块；双方都有时才比较
    if (gm && rm && norm(gm) !== norm(rm)) return false;
    const gTarget = norm(pilotName(g.event));
    if (gTarget) {
      const owner = nameToChar.get(gTarget);
      if (owner !== undefined && owner !== r.char) return false;
    }
    const rSource = norm(pilotName(r.event));
    if (rSource) {
      const owner = nameToChar.get(rSource);
      if (owner !== undefined && owner !== g.char) return false;
    }
    return true;
  };

  // 1) 估算每对角色的时钟偏移：候选时间差的众数
  const hist = new Map<string, Map<number, number>>();
  // 偏移估算只需要足够的样本：事件很多时抽样，避免大场面下候选爆炸
  const stride = Math.max(1, Math.floor(recvs.length / 4000));
  for (let ri = 0; ri < recvs.length; ri += stride) {
    const r = recvs[ri];
    const arr = gives.get(r.key);
    if (!arr) continue;
    for (let i = lowerBound(arr, r.event.t - search); i < arr.length && arr[i].event.t <= r.event.t + search; i++) {
      const g = arr[i];
      if (!compatible(g, r)) continue;
      const k = `${g.char}\u0000${r.char}`;
      let h = hist.get(k);
      if (!h) hist.set(k, (h = new Map()));
      const bin = Math.round((r.event.t - g.event.t) / 1000);
      h.set(bin, (h.get(bin) ?? 0) + 1);
    }
  }
  const offsets: ClockOffset[] = [];
  const offsetOf = new Map<string, number>();
  let maxOffset = 0;
  for (const [k, h] of hist) {
    let best = 0;
    let bestN = 0;
    let total = 0;
    for (const [bin, n] of h) {
      total += n;
      if (n > bestN || (n === bestN && Math.abs(bin) < Math.abs(best))) {
        best = bin;
        bestN = n;
      }
    }
    // 需要足够样本且众数明显（占比过半），否则当作没有系统偏移
    if (bestN >= 5 && bestN * 2 >= total) {
      const [giver, receiver] = k.split('\u0000');
      offsetOf.set(k, best * 1000);
      maxOffset = Math.max(maxOffset, Math.abs(best * 1000));
      offsets.push({ giver, receiver, offsetMs: best * 1000, samples: bestN });
    }
  }

  // 2) 收集候选边并一对一贪心
  interface Edge {
    g: Item;
    r: Item;
    d: number;
  }
  const edges: Edge[] = [];
  // 每个事件的候选对手角色集合：只有候选里出现不同角色才算有歧义（同一对角色之间周期重复的候选不影响总量）
  const rivals = new Map<Item, Set<string>>();
  const addRival = (it: Item, other: string) => {
    let set = rivals.get(it);
    if (!set) rivals.set(it, (set = new Set()));
    set.add(other);
  };
  for (const r of recvs) {
    const arr = gives.get(r.key);
    if (!arr) continue;
    for (let i = lowerBound(arr, r.event.t - maxOffset - tol); i < arr.length && arr[i].event.t <= r.event.t + maxOffset + tol; i++) {
      const g = arr[i];
      if (!compatible(g, r)) continue;
      const off = offsetOf.get(`${g.char}\u0000${r.char}`) ?? 0;
      const d = r.event.t - g.event.t - off;
      if (Math.abs(d) > tol) continue;
      edges.push({ g, r, d });
      addRival(g, r.char);
      addRival(r, g.char);
    }
  }
  edges.sort((a, b) => Math.abs(a.d) - Math.abs(b.d) || a.g.event.t - b.g.event.t || a.r.event.t - b.r.event.t);
  const paired: PairedEvent[] = [];
  for (const { g, r, d } of edges) {
    if (g.used || r.used) continue;
    g.used = r.used = true;
    paired.push({
      giver: g.char,
      receiver: r.char,
      giverEvent: g.event,
      receiverEvent: r.event,
      deltaMs: d,
      ambiguous: (rivals.get(g)?.size ?? 0) > 1 || (rivals.get(r)?.size ?? 0) > 1,
    });
  }
  paired.sort((a, b) => a.giverEvent.t - b.giverEvent.t);

  // 3) 剩下的：对方已上传且日志覆盖这一刻 → 异常；否则只是“对方没传”
  const covers = (char: string | undefined, t: number) => {
    const s = char ? span.get(char) : undefined;
    return !!s && t >= s[0] - tol && t <= s[1] + tol;
  };
  const giverOnly: Tagged[] = [];
  const receiverOnly: Tagged[] = [];
  const anomalies: Anomaly[] = [];
  const classify = (it: Item, side: 'giver' | 'receiver') => {
    const n = norm(pilotName(it.event));
    const other = n ? nameToChar.get(n) : undefined;
    if (other && other !== it.char && covers(other, it.event.t)) {
      anomalies.push({ char: it.char, event: it.event, side, counterparty: other });
    } else (side === 'giver' ? giverOnly : receiverOnly).push({ char: it.char, event: it.event });
  };
  for (const g of allGives) if (!g.used) classify(g, 'giver');
  for (const r of recvs) if (!r.used) classify(r, 'receiver');

  return { paired, giverOnly, receiverOnly, anomalies, offsets };
}

/** 配对后的有效事件流：每个配对只保留给出方，加上两类单边事件。 */
export function dedupedEvents(result: PairingResult, characters: CharacterLog[]): Tagged[] {
  const dropped = new Set<LogEvent>(result.paired.map((p) => p.receiverEvent));
  const out: Tagged[] = [];
  for (const c of characters) for (const e of c.events) if (!dropped.has(e)) out.push({ char: c.key, event: e });
  return out.sort((a, b) => a.event.t - b.event.t || a.event.seq - b.event.seq);
}
