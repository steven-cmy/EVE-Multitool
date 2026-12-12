import type { CtlKind, SecondBin } from './bins';
import { binValues, type SeriesKey } from './energy';
import type { ControlInterval } from './control';

/** 曲线保留的历史长度（秒）。 */
export const HISTORY_SECONDS = 3600;
export type RollWindow = 10 | 30 | 60;
export const ROLL_WINDOWS: RollWindow[] = [10, 30, 60];

/**
 * 滚动指标：只保留最近 60 秒的桶，`push` 之后随时读各窗口速率；
 * 累计量与按目标的累计、控制区间在同一个对象里增量维护。
 * 桶须对同一角色按 t 不减序到达；重复到达同一 (t) 的桶会被忽略（去重）。
 */
export class RollingMetrics {
  private ring: SecondBin[] = [];
  private lastT = -Infinity;
  private open = new Map<string, ControlInterval>();
  readonly closed: ControlInterval[] = [];
  readonly totals = { dmgOut: 0, dmgIn: 0, repOut: 0, repIn: 0, hitsOut: 0, missOut: 0 };
  readonly byTarget = new Map<string, number>();
  /** 最近一段时间的全部桶（曲线与毁空判定用），最多 `HISTORY_SECONDS` 秒。 */
  readonly history: SecondBin[] = [];
  now = -Infinity;

  constructor(private readonly gapSec = 5) {}

  push(bin: SecondBin): boolean {
    if (bin.t <= this.lastT) return false;
    this.lastT = bin.t;
    this.now = Math.max(this.now, bin.t);
    this.ring.push(bin);
    this.history.push(bin);
    while (this.history.length && this.history[0].t <= bin.t - HISTORY_SECONDS) this.history.shift();
    this.trim();
    this.totals.dmgOut += sum(bin.dmgOut);
    this.totals.dmgIn += bin.dmgIn;
    this.totals.repOut += sum(bin.repOut);
    this.totals.repIn += sum(bin.repIn);
    this.totals.hitsOut += bin.hitsOut;
    this.totals.missOut += bin.missOut;
    for (const [k, v] of Object.entries(bin.dmgOut)) this.byTarget.set(k, (this.byTarget.get(k) ?? 0) + v);
    for (const c of bin.ctl) this.control(bin, c.dir, c.type, c.other, c.n, c.gj);
    return true;
  }

  /** 推进时钟（没有新桶时也要让旧数据滑出窗口）。 */
  advance(nowSec: number): void {
    this.now = Math.max(this.now, nowSec);
    this.trim();
    for (const [k, i] of this.open) {
      if (this.now - i.end / 1000 > this.gapSec) {
        this.closed.push(i);
        this.open.delete(k);
      }
    }
  }

  private trim(): void {
    while (this.ring.length && this.ring[0].t <= this.now - 60) this.ring.shift();
  }

  /** 任一曲线量最近 `w` 秒的每秒速率（毁电、吸电、传电等）。 */
  rateOf(key: SeriesKey, w: RollWindow): number {
    return this.rate(w, (b) => binValues(b)[key]);
  }

  /** 最近 `w` 秒（含当前秒）的每秒速率。 */
  dps(w: RollWindow): number {
    return this.rate(w, (b) => sum(b.dmgOut));
  }
  hps(w: RollWindow): number {
    return this.rate(w, (b) => sum(b.repOut));
  }
  takenDps(w: RollWindow): number {
    return this.rate(w, (b) => b.dmgIn);
  }
  private rate(w: number, f: (b: SecondBin) => number): number {
    let s = 0;
    for (const b of this.ring) if (b.t > this.now - w) s += f(b);
    return s / w;
  }

  /** 当前仍在持续的控制区间（含已结束但尚未关闭的）与已关闭区间。 */
  intervals(): ControlInterval[] {
    return [...this.closed, ...this.open.values()].sort((a, b) => a.start - b.start);
  }

  private control(bin: SecondBin, dir: 'in' | 'out', type: CtlKind, other: string, n: number, gj: number): void {
    const key = `${bin.char}|${dir}|${type}|${other}`;
    const ms = bin.t * 1000;
    const cur = this.open.get(key);
    if (cur && ms - cur.end <= this.gapSec * 1000) {
      cur.end = ms;
      cur.count += n;
      cur.gj += gj;
    } else {
      if (cur) this.closed.push(cur);
      this.open.set(key, { char: bin.char, dir, type, other, start: ms, end: ms, count: n, gj });
    }
  }
}

const sum = (o: Record<string, number | undefined>): number => Object.values(o).reduce<number>((a, b) => a + (b ?? 0), 0);
