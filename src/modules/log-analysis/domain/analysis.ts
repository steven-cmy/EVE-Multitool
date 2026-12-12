import type { Player } from './players';
import { effectiveDamage } from './structureCaps';
import type { Tagged } from './pairing';
import type { EwarType, HitQuality, RepLayer } from './types';

export interface Metrics {
  /** 输出：命中伤害合计（建筑目标已扣去 deflected）、命中次数、miss 次数。 */
  dmgOut: number;
  hitsOut: number;
  missOut: number;
  /** 被建筑伤害上限削掉的部分（单列，不计入 dmgOut）。 */
  deflected: number;
  quality: Record<HitQuality, number>;
  /** 首末输出之间扣掉超过空窗阈值的间隔后的活跃秒数。 */
  activeSec: number;
  avgDps: number;
  peakDps: { 10: number; 30: number; 60: number };
  dmgIn: number;
  hitsIn: number;
  missIn: number;
  peakInDps10: number;
  repOut: Record<RepLayer, number>;
  repIn: Record<RepLayer, number>;
  capOut: number;
  capIn: number;
  /** 中和/吸取，单位 GJ。 */
  neutOut: number;
  neutIn: number;
  nosOut: number;
  nosIn: number;
  ewarIn: Record<EwarType, number>;
  ewarOut: Record<EwarType, number>;
  bounty: number;
  first?: number;
  last?: number;
}

const zeroQuality = (): Record<HitQuality, number> => ({ wrecks: 0, smashes: 0, penetrates: 0, hits: 0, glances: 0, grazes: 0 });
const zeroLayer = (): Record<RepLayer, number> => ({ shield: 0, armor: 0, hull: 0 });
const zeroEwar = (): Record<EwarType, number> => ({ scram: 0, disrupt: 0, ecm: 0 });

export const emptyMetrics = (): Metrics => ({
  dmgOut: 0, hitsOut: 0, missOut: 0, deflected: 0, quality: zeroQuality(), activeSec: 0, avgDps: 0,
  peakDps: { 10: 0, 30: 0, 60: 0 }, dmgIn: 0, hitsIn: 0, missIn: 0, peakInDps10: 0,
  repOut: zeroLayer(), repIn: zeroLayer(), capOut: 0, capIn: 0, neutOut: 0, neutIn: 0, nosOut: 0, nosIn: 0,
  ewarIn: zeroEwar(), ewarOut: zeroEwar(), bounty: 0,
});

/** 滑窗内的最大累计量除以窗口秒数。`pts` 须按时间排好，单位毫秒。 */
export function peakRate(pts: { t: number; v: number }[], windowSec: number): number {
  const w = windowSec * 1000;
  let sum = 0;
  let best = 0;
  let lo = 0;
  for (let hi = 0; hi < pts.length; hi++) {
    sum += pts[hi].v;
    while (pts[hi].t - pts[lo].t >= w) sum -= pts[lo++].v;
    if (sum > best) best = sum;
  }
  return best / windowSec;
}

export interface AnalysisOptions {
  /** 两次输出间隔超过它就算空窗，不计入活跃时间（秒）。 */
  gapSec?: number;
}

/** 汇总一组事件（通常是一个玩家、一个角色或全队）。 */
export function computeMetrics(events: Tagged[], opts: AnalysisOptions = {}): Metrics {
  const gap = (opts.gapSec ?? 15) * 1000;
  const m = emptyMetrics();
  const outPts: { t: number; v: number }[] = [];
  const inPts: { t: number; v: number }[] = [];
  const ordered = [...events].sort((a, b) => a.event.t - b.event.t || a.event.seq - b.event.seq);
  for (const { event: e } of ordered) {
    m.first = m.first === undefined ? e.t : Math.min(m.first, e.t);
    m.last = m.last === undefined ? e.t : Math.max(m.last, e.t);
    switch (e.kind) {
      case 'dmgOut': {
        const v = effectiveDamage(e);
        m.dmgOut += v;
        m.deflected += e.deflected ?? 0;
        m.hitsOut++;
        if (e.quality) m.quality[e.quality]++;
        outPts.push({ t: e.t, v });
        break;
      }
      case 'missOut': m.missOut++; break;
      case 'dmgIn': {
        const v = effectiveDamage(e);
        m.dmgIn += v;
        m.hitsIn++;
        inPts.push({ t: e.t, v });
        break;
      }
      case 'missIn': m.missIn++; break;
      case 'repOut': if (e.layer) m.repOut[e.layer] += e.amount ?? 0; break;
      case 'repIn': if (e.layer) m.repIn[e.layer] += e.amount ?? 0; break;
      case 'capOut': m.capOut += e.amount ?? 0; break;
      case 'capIn': m.capIn += e.amount ?? 0; break;
      case 'neutOut': m.neutOut += e.amount ?? 0; break;
      case 'neutIn': m.neutIn += e.amount ?? 0; break;
      case 'nosOut': m.nosOut += e.amount ?? 0; break;
      case 'nosIn': m.nosIn += e.amount ?? 0; break;
      case 'ewarIn': if (e.ewar) m.ewarIn[e.ewar]++; break;
      case 'ewarOut': if (e.ewar) m.ewarOut[e.ewar]++; break;
      case 'bounty': m.bounty += e.amount ?? 0; break;
      default: break;
    }
  }
  if (outPts.length > 0) {
    let active = 0;
    for (let i = 1; i < outPts.length; i++) {
      const d = outPts[i].t - outPts[i - 1].t;
      if (d <= gap) active += d;
    }
    // 单次输出也算 1 秒，避免除零
    m.activeSec = Math.max(1, active / 1000);
    m.avgDps = m.dmgOut / m.activeSec;
    m.peakDps = { 10: peakRate(outPts, 10), 30: peakRate(outPts, 30), 60: peakRate(outPts, 60) };
  }
  if (inPts.length > 0) m.peakInDps10 = peakRate(inPts, 10);
  return m;
}

/** 按玩家汇总：玩家下所有角色的事件合在一起。 */
export function metricsByPlayer(events: Tagged[], players: Player[], opts?: AnalysisOptions): Map<string, Metrics> {
  const owner = new Map<string, string>();
  for (const p of players) for (const c of p.characters) owner.set(c, p.id);
  const groups = new Map<string, Tagged[]>();
  for (const x of events) {
    const id = owner.get(x.char);
    if (!id) continue;
    let g = groups.get(id);
    if (!g) groups.set(id, (g = []));
    g.push(x);
  }
  return new Map([...groups].map(([id, evs]) => [id, computeMetrics(evs, opts)]));
}

export interface TimelineSeries {
  bucketMs: number;
  start: number;
  /** 桶数。 */
  length: number;
  /** 各玩家的输出（每桶伤害合计），键为玩家 ID。 */
  out: Map<string, number[]>;
  /** 全队受到的伤害。 */
  taken: number[];
}

/** 按固定桶宽统计输出/受击，用于时间线图。桶宽自动取到约 120 个桶。 */
export function buildTimeline(events: Tagged[], players: Player[], bucketSec?: number): TimelineSeries | undefined {
  const rel = events.filter((x) => x.event.kind === 'dmgOut' || x.event.kind === 'dmgIn');
  if (rel.length === 0) return undefined;
  let lo = Infinity;
  let hi = -Infinity;
  for (const { event: e } of rel) {
    lo = Math.min(lo, e.t);
    hi = Math.max(hi, e.t);
  }
  const span = hi - lo;
  const sec = bucketSec ?? [1, 2, 5, 10, 30, 60, 120, 300, 600, 1800].find((s) => span / (s * 1000) <= 150) ?? 3600;
  const bucketMs = sec * 1000;
  const length = Math.floor(span / bucketMs) + 1;
  const owner = new Map<string, string>();
  for (const p of players) for (const c of p.characters) owner.set(c, p.id);
  const out = new Map<string, number[]>();
  const taken = new Array<number>(length).fill(0);
  for (const { char, event: e } of rel) {
    const i = Math.floor((e.t - lo) / bucketMs);
    const v = effectiveDamage(e);
    if (e.kind === 'dmgIn') taken[i] += v;
    else {
      const id = owner.get(char) ?? char;
      let arr = out.get(id);
      if (!arr) out.set(id, (arr = new Array<number>(length).fill(0)));
      arr[i] += v;
    }
  }
  return { bucketMs, start: lo, length, out, taken };
}
