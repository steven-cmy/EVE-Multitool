import { BinBuilder, type SecondBin } from './bins';
import { RollingMetrics } from './rolling';
import type { EventSource } from './tail';

export interface LiveChar {
  char: string;
  name?: string;
  metrics: RollingMetrics;
  lastEventAt?: number;
}

/**
 * 实时会话：把 `LogTailer` 的新事件装成每秒桶，喂给每个角色的滚动指标。
 * 与离线分析用同一批纯函数；`onBins` 用于把新桶交给上传线路（R1）。
 */
export class LiveSession {
  readonly chars = new Map<string, LiveChar>();
  private builders = new Map<string, BinBuilder>();
  /** 已出现的未知角色（头部和文件名都读不到）的事件数，仅作提示。 */
  unattributed = 0;

  constructor(
    private readonly tailer: EventSource,
    private readonly opts: { gapSec?: number; onBins?: (bins: SecondBin[]) => void } = {},
  ) {}

  async step(now: number): Promise<void> {
    const batches = await this.tailer.poll(now);
    const fresh: SecondBin[] = [];
    for (const b of batches) {
      if (!b.char) {
        this.unattributed += b.events.length;
        continue;
      }
      let c = this.chars.get(b.char);
      if (!c) {
        c = { char: b.char, name: b.name, metrics: new RollingMetrics(this.opts.gapSec ?? 5) };
        this.chars.set(b.char, c);
        this.builders.set(b.char, new BinBuilder(b.char));
      }
      if (b.name) c.name = b.name;
      const builder = this.builders.get(b.char)!;
      for (const e of [...b.events].sort((x, y) => x.t - y.t || x.seq - y.seq)) {
        const done = builder.push(e);
        if (done) fresh.push(done);
        c.lastEventAt = Math.max(c.lastEventAt ?? 0, e.t);
      }
    }
    const nowSec = Math.floor(now / 1000);
    for (const builder of this.builders.values()) {
      const done = builder.flushBefore(nowSec);
      if (done) fresh.push(done);
    }
    for (const [k, c] of this.chars) {
      for (const bin of fresh) if (bin.char === k) c.metrics.push(bin);
      const last = c.lastEventAt !== undefined ? Math.floor(c.lastEventAt / 1000) : nowSec;
      c.metrics.advance(Math.max(nowSec, last));
    }
    if (fresh.length) this.opts.onBins?.(fresh);
  }
}
