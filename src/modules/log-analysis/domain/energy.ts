import type { SecondBin } from './bins';

/**
 * 电容与曲线：从每秒桶得到随时间的速率曲线，并判断“毁空”（中和/吸取打不出量）。
 * 离线整场和实时会话共用同一批桶，所以口径一致。
 *
 * 日志里的量（真实样本）：
 * - `N GJ energy neutralized 目标`（毁电，出/入靠色码区分）；目标电容已空时 N 为 0；
 * - `+N GJ energy drained from X`（吸电，我方从 X 吸到 N）、`-N GJ energy drained to X`（X 从我方吸走）；
 * - `N remote capacitor transmitted by|to X`（传电：by=收到，to=给出）。
 */
export type SeriesKey =
  | 'dmgOut'
  | 'dmgIn'
  | 'repOut'
  | 'repIn'
  | 'neutOut'
  | 'nosOut'
  | 'neutIn'
  | 'nosIn'
  | 'capOut'
  | 'capIn';
export const SERIES_KEYS: SeriesKey[] = ['dmgOut', 'dmgIn', 'repOut', 'repIn', 'neutOut', 'nosOut', 'neutIn', 'nosIn', 'capOut', 'capIn'];

const sum = (o: Record<string, number | undefined>): number => Object.values(o).reduce<number>((a, b) => a + (b ?? 0), 0);
const gj = (b: SecondBin, dir: 'in' | 'out', type: 'neut' | 'nos'): number =>
  b.ctl.reduce((a, c) => (c.dir === dir && c.type === type ? a + c.gj : a), 0);

/** 一个桶里每条曲线的当秒量。 */
export function binValues(b: SecondBin): Record<SeriesKey, number> {
  return {
    dmgOut: sum(b.dmgOut),
    dmgIn: b.dmgIn,
    repOut: sum(b.repOut),
    repIn: sum(b.repIn),
    neutOut: gj(b, 'out', 'neut'),
    nosOut: gj(b, 'out', 'nos'),
    neutIn: gj(b, 'in', 'neut'),
    nosIn: gj(b, 'in', 'nos'),
    capOut: b.capOut,
    capIn: b.capIn,
  };
}

export interface Series {
  /** 第一个点的整秒（UTC）。 */
  t0: number;
  /** 相邻点相隔的秒数（长场次会降采样）。 */
  step: number;
  /** 每个点是 `window` 秒内的平均每秒量（梯形窗口，向前取）。 */
  values: Record<SeriesKey, number[]>;
}

export const MAX_POINTS = 600;

/**
 * 把一组桶（可以来自多个角色，也可以只取一个）叠加成时间序列。
 * 缺的秒当 0；`windowSec` 为滚动平均窗口；点数超过 `maxPoints` 时按固定步长降采样（取窗口内平均）。
 */
export function buildSeries(bins: SecondBin[], windowSec = 10, maxPoints = MAX_POINTS): Series | undefined {
  if (bins.length === 0) return undefined;
  let lo = Infinity;
  let hi = -Infinity;
  for (const b of bins) {
    lo = Math.min(lo, b.t);
    hi = Math.max(hi, b.t);
  }
  const n = hi - lo + 1;
  const raw = Object.fromEntries(SERIES_KEYS.map((k) => [k, new Float64Array(n)])) as Record<SeriesKey, Float64Array>;
  for (const b of bins) {
    const v = binValues(b);
    for (const k of SERIES_KEYS) raw[k][b.t - lo] += v[k];
  }
  const step = Math.max(1, Math.ceil(n / maxPoints));
  const count = Math.ceil(n / step);
  const values = Object.fromEntries(SERIES_KEYS.map((k) => [k, [] as number[]])) as Record<SeriesKey, number[]>;
  for (const k of SERIES_KEYS) {
    // 前缀和，窗口 [i - w + 1, i]
    const pre = new Float64Array(n + 1);
    for (let i = 0; i < n; i++) pre[i + 1] = pre[i] + raw[k][i];
    for (let p = 0; p < count; p++) {
      const end = Math.min(n - 1, p * step + step - 1);
      const w = Math.max(windowSec, step);
      const start = Math.max(0, end - w + 1);
      values[k].push((pre[end + 1] - pre[start]) / (end - start + 1));
    }
  }
  return { t0: lo, step, values };
}

export interface DryConfig {
  /** 每周期平均量不超过本角色“满额周期量”的这个比例，就算接近 0。 */
  ratio: number;
  /** 窗口内至少这么多周期才判断，避免单次未命中误报。 */
  minCycles: number;
  /** 判断窗口（秒）。 */
  windowSec: number;
  /** 同一目标两次相邻周期超过这么多秒就算断开。 */
  gapSec: number;
}
export const DRY_DEFAULTS: DryConfig = { ratio: 0.05, minCycles: 3, windowSec: 12, gapSec: 12 };

export interface DryWarning {
  char: string;
  type: 'neut' | 'nos';
  /** 被毁/被吸的对方。 */
  other: string;
  /** 毫秒 UTC。 */
  start: number;
  end: number;
  /** 窗口内的周期数与平均每周期量（GJ）。 */
  cycles: number;
  perCycle: number;
  /** 本角色对同类模块见过的满额周期量（GJ）。0 表示从没打出过量。 */
  full: number;
  /** 周期量恰好为 0。 */
  zero: boolean;
}

/**
 * 毁空判定：对每个（角色、毁电/吸电、对方）：
 * 1. 满额周期量 = 该角色这一类里，任一秒内“GJ ÷ 周期数”的最大值（见过的最大单周期量）；
 * 2. 取最近 `windowSec` 秒窗口，周期数 ≥ `minCycles` 且平均每周期量 ≤ 满额 × `ratio` 即为“毁空”；
 * 3. 连续满足条件的秒合并为一段。
 * 平均量为 0（或满额也是 0）的段标记为 `zero`。
 * 注意：吸电一般在自己的电容比目标低时才有量，所以吸电为 0 也可能是“你比目标电容还高”。
 * 例外：SDE 属性 nosOverride（1945）为 1 的舰船（血袭者系）不受这个限制。日志不记录自己的船型，这里不区分。
 */
export function detectDry(bins: SecondBin[], cfg: DryConfig = DRY_DEFAULTS): DryWarning[] {
  type Pt = { t: number; n: number; gj: number };
  const full = new Map<string, number>();
  const groups = new Map<string, Pt[]>();
  for (const b of bins) {
    for (const c of b.ctl) {
      if (c.dir !== 'out' || (c.type !== 'neut' && c.type !== 'nos') || c.n <= 0) continue;
      const fk = `${b.char}|${c.type}`;
      full.set(fk, Math.max(full.get(fk) ?? 0, c.gj / c.n));
      const gk = `${fk}|${c.other}`;
      let g = groups.get(gk);
      if (!g) groups.set(gk, (g = []));
      g.push({ t: b.t, n: c.n, gj: c.gj });
    }
  }
  const out: DryWarning[] = [];
  for (const [gk, pts] of groups) {
    const [char, type, ...rest] = gk.split('|');
    const other = rest.join('|');
    const ref = full.get(`${char}|${type}`) ?? 0;
    pts.sort((a, b) => a.t - b.t);
    let cur: DryWarning | undefined;
    let lastDryT = -Infinity;
    for (let i = 0; i < pts.length; i++) {
      // 窗口内的点（含当前）
      let n = 0;
      let g = 0;
      for (let j = i; j >= 0 && pts[i].t - pts[j].t < cfg.windowSec; j--) {
        n += pts[j].n;
        g += pts[j].gj;
      }
      const per = n ? g / n : 0;
      const dry = n >= cfg.minCycles && per <= ref * cfg.ratio;
      if (!dry) continue;
      if (cur && pts[i].t - lastDryT <= cfg.gapSec) {
        cur.end = pts[i].t * 1000;
        cur.cycles = n;
        cur.perCycle = per;
        cur.zero = cur.zero && per === 0;
      } else {
        if (cur) out.push(cur);
        cur = { char, type: type as 'neut' | 'nos', other, start: pts[i].t * 1000, end: pts[i].t * 1000, cycles: n, perCycle: per, full: ref, zero: per === 0 };
      }
      lastDryT = pts[i].t;
    }
    if (cur) out.push(cur);
  }
  return out.sort((a, b) => a.start - b.start);
}

/** 一组桶里每条曲线量的总和（GJ 或伤害/维修量）。 */
export function energyTotals(bins: SecondBin[]): Record<SeriesKey, number> {
  const t = Object.fromEntries(SERIES_KEYS.map((k) => [k, 0])) as Record<SeriesKey, number>;
  for (const b of bins) {
    const v = binValues(b);
    for (const k of SERIES_KEYS) t[k] += v[k];
  }
  return t;
}

/** 房间观看端每收到一条快照记一个点。 */
export interface RoomPoint {
  t: number;
  dps: number;
  hps: number;
  /** 毁电、吸电、传电给出、被毁电、被吸电、收到传电（GJ/s）。 */
  cap: number[];
}

/**
 * 房间的曲线：点之间按秒向前填充，再按需降采样。
 * 房间只下发速率（DPS 10 秒、维修与电容 30 秒），所以没有“承受伤害/收到维修”两条。
 */
export function seriesFromRoom(points: RoomPoint[], maxPoints = MAX_POINTS): Series | undefined {
  if (points.length === 0) return undefined;
  const t0 = points[0].t;
  const n = points[points.length - 1].t - t0 + 1;
  const step = Math.max(1, Math.ceil(n / maxPoints));
  const values = Object.fromEntries(SERIES_KEYS.map((k) => [k, [] as number[]])) as Record<SeriesKey, number[]>;
  let j = 0;
  for (let s = 0; s < n; s += step) {
    while (j + 1 < points.length && points[j + 1].t - t0 <= s) j++;
    const p = points[j];
    values.dmgOut.push(p.dps);
    values.repOut.push(p.hps);
    values.dmgIn.push(0);
    values.repIn.push(0);
    (['neutOut', 'nosOut', 'capOut', 'neutIn', 'nosIn', 'capIn'] as const).forEach((k, i) => values[k].push(p.cap[i] ?? 0));
  }
  return { t0, step, values };
}
