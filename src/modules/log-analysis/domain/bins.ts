import type { Tagged } from './pairing';
import { effectiveDamage } from './structureCaps';
import { targetKey } from './targets';
import type { EwarType, RepLayer } from './types';

/**
 * 每秒聚合桶：实时线路的传输单位，也是滚动指标的输入。
 * 一个桶 = 一个角色（日志所有者）在某一整秒内的全部战斗事件汇总。
 * 离线整场分析和实时增量更新走同一套桶，所以数字口径一致。
 */
export type CtlKind = EwarType | 'neut' | 'nos';

export interface CtlEntry {
  dir: 'in' | 'out';
  type: CtlKind;
  /** 对方名字（来源或目标）；隐私模式下为 '?'。 */
  other: string;
  /** 该秒内的周期数。 */
  n: number;
  /** 中和/吸取的能量（GJ），电子战为 0。 */
  gj: number;
}

export interface SecondBin {
  /** 角色键（`id:<n>` 或 `name:<n>`）。 */
  char: string;
  /** 自 epoch 起的整秒（UTC）。 */
  t: number;
  /** 该角色的单调序号，用于确认与去重；同一 (char, t) 重发时 seq 相同。 */
  seq: number;
  /** 输出：目标键 → 有效伤害（建筑目标已扣 deflected）。 */
  dmgOut: Record<string, number>;
  deflected: number;
  hitsOut: number;
  missOut: number;
  dmgIn: number;
  hitsIn: number;
  missIn: number;
  repOut: Partial<Record<RepLayer, number>>;
  repIn: Partial<Record<RepLayer, number>>;
  capOut: number;
  capIn: number;
  ctl: CtlEntry[];
}

export const newBin = (char: string, t: number, seq: number): SecondBin => ({
  char, t, seq, dmgOut: {}, deflected: 0, hitsOut: 0, missOut: 0, dmgIn: 0, hitsIn: 0, missIn: 0,
  repOut: {}, repIn: {}, capOut: 0, capIn: 0, ctl: [],
});

const CTL_KIND = { ewarIn: ['in', null], ewarOut: ['out', null], neutIn: ['in', 'neut'], neutOut: ['out', 'neut'], nosIn: ['in', 'nos'], nosOut: ['out', 'nos'] } as const;

/** 把一个事件累加进桶。桶的 t 必须等于事件所在整秒。 */
export function addToBin(bin: SecondBin, e: Tagged['event']): void {
  switch (e.kind) {
    case 'dmgOut': {
      const k = targetKey(e.who);
      bin.dmgOut[k] = (bin.dmgOut[k] ?? 0) + effectiveDamage(e);
      bin.deflected += e.deflected ?? 0;
      bin.hitsOut++;
      break;
    }
    case 'missOut': bin.missOut++; break;
    case 'dmgIn': bin.dmgIn += effectiveDamage(e); bin.hitsIn++; break;
    case 'missIn': bin.missIn++; break;
    case 'repOut': if (e.layer) bin.repOut[e.layer] = (bin.repOut[e.layer] ?? 0) + (e.amount ?? 0); break;
    case 'repIn': if (e.layer) bin.repIn[e.layer] = (bin.repIn[e.layer] ?? 0) + (e.amount ?? 0); break;
    case 'capOut': bin.capOut += e.amount ?? 0; break;
    case 'capIn': bin.capIn += e.amount ?? 0; break;
    case 'ewarIn': case 'ewarOut': case 'neutIn': case 'neutOut': case 'nosIn': case 'nosOut': {
      const [dir, fixed] = CTL_KIND[e.kind];
      const type = fixed ?? e.ewar;
      if (!type) break;
      const other = e.who?.name ?? '?';
      let c = bin.ctl.find((x) => x.dir === dir && x.type === type && x.other === other);
      if (!c) bin.ctl.push((c = { dir, type, other, n: 0, gj: 0 }));
      c.n++;
      if (fixed) c.gj += e.amount ?? 0;
      break;
    }
    default: break;
  }
}

/** 增量装桶器：事件按时间喂入，每个整秒结束（或 flush）时吐出桶。 */
export class BinBuilder {
  private cur?: SecondBin;
  private seq = 0;
  constructor(private readonly char: string) {}

  /** 喂一个事件；若它落在新的一秒，返回刚结束的那个桶。事件须按时间不减序到达。 */
  push(e: Tagged['event']): SecondBin | undefined {
    const t = Math.floor(e.t / 1000);
    let done: SecondBin | undefined;
    if (this.cur && t !== this.cur.t) {
      done = this.cur;
      this.cur = undefined;
    }
    if (!this.cur) this.cur = newBin(this.char, t, this.seq++);
    addToBin(this.cur, e);
    return done;
  }

  /** 当前桶所在整秒早于 `tSec` 时结算它（实时：不等下一个事件）。 */
  flushBefore(tSec: number): SecondBin | undefined {
    return this.cur && this.cur.t < tSec ? this.flush() : undefined;
  }

  flush(): SecondBin | undefined {
    const d = this.cur;
    this.cur = undefined;
    return d;
  }
}

/** 离线：把一组事件折叠成桶（按角色、按秒排序）。 */
export function toBins(events: Tagged[]): SecondBin[] {
  const byChar = new Map<string, Tagged['event'][]>();
  for (const { char, event } of events) {
    let g = byChar.get(char);
    if (!g) byChar.set(char, (g = []));
    g.push(event);
  }
  const out: SecondBin[] = [];
  for (const [char, evs] of byChar) {
    evs.sort((a, b) => a.t - b.t || a.seq - b.seq);
    const b = new BinBuilder(char);
    for (const e of evs) {
      const d = b.push(e);
      if (d) out.push(d);
    }
    const last = b.flush();
    if (last) out.push(last);
  }
  return out.sort((a, b) => a.t - b.t || (a.char < b.char ? -1 : 1));
}

/** 隐私模式：不上传目标名与对方名，目标全部归为“?”。 */
export function anonymizeBin(bin: SecondBin): SecondBin {
  const total = Object.values(bin.dmgOut).reduce((a, b) => a + b, 0);
  return {
    ...bin,
    dmgOut: total > 0 ? { '?': total } : {},
    ctl: bin.ctl.map((c) => ({ ...c, other: '?' })),
  };
}
