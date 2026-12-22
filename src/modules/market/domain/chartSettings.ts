import { makeBasis, parsePriceBasis, type PriceBasis as TradeBasis } from '@/shared/market/priceBasis';

/**
 * 价格分析图的全部开关与参数：默认值、取值范围、读写 localStorage。
 * 读入的数据逐项校验，缺失或越界的项回到默认值（数字则夹到范围内）。
 */

export const RANGES = ['7', '30', '90', '180', '365', 'all'] as const;
export type HistoryRange = (typeof RANGES)[number];

export const PRICE_STYLES = ['range', 'band', 'line'] as const;
export type PriceStyle = (typeof PRICE_STYLES)[number];

/** 历史没有开盘/收盘价；指标可以基于这几种日线价格 */
export const PRICE_BASES = ['average', 'mid', 'highest', 'lowest'] as const;
export type PriceBasis = (typeof PRICE_BASES)[number];

export const MA_TYPES = ['sma', 'ema'] as const;
export type MaType = (typeof MA_TYPES)[number];

export const VOLUME_METRICS = ['volume', 'turnover', 'orders'] as const;
export type VolumeMetric = (typeof VOLUME_METRICS)[number];

export const TRADE_SIDES = ['buy', 'sell'] as const;
export type TradeSide = (typeof TRADE_SIDES)[number];

export const LIQUIDITY_PARTS = ['turnover', 'orders', 'activity', 'spread'] as const;
export type LiquidityPart = (typeof LIQUIDITY_PARTS)[number];
/** 各项的相对权重，计算时按总和归一化，不要求加起来等于 100 */
export type LiquidityWeights = Record<LiquidityPart, number>;

export const DEFAULT_LIQUIDITY_WEIGHTS: Readonly<LiquidityWeights> = {
  turnover: 40,
  orders: 20,
  activity: 20,
  spread: 20,
};

export interface MaSetting {
  enabled: boolean;
  type: MaType;
  period: number;
}

export interface ChartSettings {
  range: HistoryRange;
  logScale: boolean;
  priceStyle: PriceStyle;
  /** 全宇宙合并历史的样式：最高最低容易被个别星域的异常成交拉偏，默认只画均价 */
  universeStyle: PriceStyle;
  priceBasis: PriceBasis;
  /** 把当日最高/最低限制在均价的 N 倍以内，避免个别异常成交撑爆坐标 */
  trimSpikes: boolean;
  spikeFactor: number;
  ma: [MaSetting, MaSetting, MaSetting];
  bollinger: { enabled: boolean; period: number; multiplier: number };
  channel: { enabled: boolean; period: number };
  volume: { enabled: boolean; metric: VolumeMetric; maEnabled: boolean; maPeriod: number };
  volatility: { enabled: boolean; window: number; annualized: boolean };
  dailyRange: { enabled: boolean };
  markers: { enabled: boolean; window: number; multiplier: number };
  releases: { enabled: boolean; events: boolean; balance: boolean; offers: boolean };
  liquidity: { window: number; weights: LiquidityWeights };
  orders: { filterOutliers: boolean; outlierFactor: number };
  depth: { windowPercent: number; levels: number; logScale: boolean };
  slippage: { side: TradeSide; quantity: number };
  /** fromBasis：起点买入价口径；toBasis：终点卖出价口径（买单/卖单 × 最优价/5% 价） */
  compare: { hubs: string[]; percent: boolean; fromBasis: TradeBasis; toBasis: TradeBasis };
  arbitrage: {
    salesTax: number;
    brokerFee: number;
    cargo: number;
    haulCost: number;
    budget: number;
    minMargin: number;
  };
}

export const SETTINGS_STORAGE_KEY = 'market-chart-settings';

export const HUB_KEYS = ['jita', 'amarr', 'dodixie', 'rens', 'hek'];

export const defaultChartSettings = (): ChartSettings => ({
  range: '90',
  logScale: false,
  priceStyle: 'range',
  universeStyle: 'line',
  priceBasis: 'average',
  trimSpikes: false,
  spikeFactor: 3,
  ma: [
    { enabled: true, type: 'sma', period: 7 },
    { enabled: true, type: 'sma', period: 30 },
    { enabled: false, type: 'ema', period: 90 },
  ],
  bollinger: { enabled: false, period: 20, multiplier: 2 },
  channel: { enabled: false, period: 20 },
  volume: { enabled: true, metric: 'volume', maEnabled: false, maPeriod: 20 },
  volatility: { enabled: false, window: 30, annualized: false },
  dailyRange: { enabled: false },
  markers: { enabled: false, window: 20, multiplier: 3 },
  releases: { enabled: true, events: false, balance: false, offers: false },
  liquidity: { window: 30, weights: { ...DEFAULT_LIQUIDITY_WEIGHTS } },
  orders: { filterOutliers: true, outlierFactor: 10 },
  depth: { windowPercent: 25, levels: 50, logScale: false },
  slippage: { side: 'buy', quantity: 1000 },
  compare: { hubs: [...HUB_KEYS], percent: false, fromBasis: 'sellBest', toBasis: 'buyBest' },
  arbitrage: {
    salesTax: 7.5,
    brokerFee: 3,
    cargo: 0,
    haulCost: 0,
    budget: 0,
    minMargin: 0,
  },
});

/** 数字项的取值范围，键是设置里的路径；输入框和读取校验共用 */
export const LIMITS = {
  spikeFactor: [1.1, 100],
  period: [2, 400],
  multiplier: [0.5, 5],
  markerMultiplier: [1.1, 50],
  liquidityWindow: [7, 365],
  weight: [0, 100],
  outlierFactor: [1.1, 1000],
  windowPercent: [0, 1000],
  levels: [0, 500],
  quantity: [1, 1e15],
  percent: [0, 100],
  cargo: [0, 1e9],
  isk: [0, 1e18],
  margin: [0, 10000],
} as const satisfies Record<string, readonly [number, number]>;

export type LimitKey = keyof typeof LIMITS;

const asRecord = (value: unknown): Record<string, unknown> =>
  typeof value === 'object' && value !== null ? (value as Record<string, unknown>) : {};

const bool = (value: unknown, fallback: boolean): boolean =>
  typeof value === 'boolean' ? value : fallback;

const num = (value: unknown, fallback: number, key: LimitKey, integer = false): number => {
  if (typeof value !== 'number' || !Number.isFinite(value)) {
    return fallback;
  }
  const [min, max] = LIMITS[key];
  const clamped = Math.min(max, Math.max(min, value));
  return integer ? Math.round(clamped) : clamped;
};

const oneOf = <T extends string>(value: unknown, options: readonly T[], fallback: T): T =>
  options.includes(value as T) ? (value as T) : fallback;

/**
 * 起点/终点口径。旧版本只有一个 quoteBasis（最优价/5% 价）和成交方式 mode：
 * instant = 吃卖单 → 卖给买单，list = 吃卖单 → 挂卖单；把它们换算成两个口径。
 */
const legacyBases = (
  compare: Record<string, unknown>,
  arbitrage: Record<string, unknown>,
  fallback: { fromBasis: TradeBasis; toBasis: TradeBasis },
): { fromBasis: TradeBasis; toBasis: TradeBasis } => {
  if (compare.fromBasis !== undefined || compare.toBasis !== undefined) {
    return {
      fromBasis: parsePriceBasis(compare.fromBasis, fallback.fromBasis),
      toBasis: parsePriceBasis(compare.toBasis, fallback.toBasis),
    };
  }
  const method = compare.quoteBasis === 'fivePercent' ? 'fivePercent' : 'best';
  if (arbitrage.mode === 'list') {
    return { fromBasis: makeBasis('sell', method), toBasis: makeBasis('sell', method) };
  }
  return { fromBasis: fallback.fromBasis, toBasis: fallback.toBasis };
};

export function sanitizeChartSettings(raw: unknown): ChartSettings {
  const d = defaultChartSettings();
  const s = asRecord(raw);
  const ma = Array.isArray(s.ma) ? s.ma : [];
  const group = (name: string) => asRecord(s[name]);

  const bollinger = group('bollinger');
  const channel = group('channel');
  const volume = group('volume');
  const volatility = group('volatility');
  const markers = group('markers');
  const releases = group('releases');
  const orders = group('orders');
  const depth = group('depth');
  const slippage = group('slippage');
  const compare = group('compare');
  const arbitrage = group('arbitrage');
  const liquidity = group('liquidity');
  const weights = asRecord(liquidity.weights);

  const period = (value: unknown, fallback: number) => num(value, fallback, 'period', true);

  return {
    range: oneOf(s.range, RANGES, d.range),
    logScale: bool(s.logScale, d.logScale),
    priceStyle: oneOf(s.priceStyle, PRICE_STYLES, d.priceStyle),
    universeStyle: oneOf(s.universeStyle, PRICE_STYLES, d.universeStyle),
    priceBasis: oneOf(s.priceBasis, PRICE_BASES, d.priceBasis),
    trimSpikes: bool(s.trimSpikes, d.trimSpikes),
    spikeFactor: num(s.spikeFactor, d.spikeFactor, 'spikeFactor'),
    ma: d.ma.map((fallback, index) => {
      const item = asRecord(ma[index]);
      return {
        enabled: bool(item.enabled, fallback.enabled),
        type: oneOf(item.type, MA_TYPES, fallback.type),
        period: period(item.period, fallback.period),
      };
    }) as ChartSettings['ma'],
    bollinger: {
      enabled: bool(bollinger.enabled, d.bollinger.enabled),
      period: period(bollinger.period, d.bollinger.period),
      multiplier: num(bollinger.multiplier, d.bollinger.multiplier, 'multiplier'),
    },
    channel: {
      enabled: bool(channel.enabled, d.channel.enabled),
      period: period(channel.period, d.channel.period),
    },
    volume: {
      enabled: bool(volume.enabled, d.volume.enabled),
      metric: oneOf(volume.metric, VOLUME_METRICS, d.volume.metric),
      maEnabled: bool(volume.maEnabled, d.volume.maEnabled),
      maPeriod: period(volume.maPeriod, d.volume.maPeriod),
    },
    volatility: {
      enabled: bool(volatility.enabled, d.volatility.enabled),
      window: period(volatility.window, d.volatility.window),
      annualized: bool(volatility.annualized, d.volatility.annualized),
    },
    dailyRange: { enabled: bool(group('dailyRange').enabled, d.dailyRange.enabled) },
    markers: {
      enabled: bool(markers.enabled, d.markers.enabled),
      window: period(markers.window, d.markers.window),
      multiplier: num(markers.multiplier, d.markers.multiplier, 'markerMultiplier'),
    },
    releases: {
      enabled: bool(releases.enabled, d.releases.enabled),
      events: bool(releases.events, d.releases.events),
      balance: bool(releases.balance, d.releases.balance),
      offers: bool(releases.offers, d.releases.offers),
    },
    liquidity: {
      window: num(liquidity.window, d.liquidity.window, 'liquidityWindow', true),
      weights: Object.fromEntries(
        LIQUIDITY_PARTS.map((part) => [
          part,
          num(weights[part], d.liquidity.weights[part], 'weight'),
        ]),
      ) as LiquidityWeights,
    },
    orders: {
      filterOutliers: bool(orders.filterOutliers, d.orders.filterOutliers),
      outlierFactor: num(orders.outlierFactor, d.orders.outlierFactor, 'outlierFactor'),
    },
    depth: {
      windowPercent: num(depth.windowPercent, d.depth.windowPercent, 'windowPercent'),
      levels: num(depth.levels, d.depth.levels, 'levels', true),
      logScale: bool(depth.logScale, d.depth.logScale),
    },
    slippage: {
      side: oneOf(slippage.side, TRADE_SIDES, d.slippage.side),
      quantity: num(slippage.quantity, d.slippage.quantity, 'quantity', true),
    },
    compare: {
      hubs: Array.isArray(compare.hubs)
        ? HUB_KEYS.filter((key) => (compare.hubs as unknown[]).includes(key))
        : d.compare.hubs,
      percent: bool(compare.percent, d.compare.percent),
      ...legacyBases(compare, arbitrage, d.compare),
    },
    arbitrage: {
      salesTax: num(arbitrage.salesTax, d.arbitrage.salesTax, 'percent'),
      brokerFee: num(arbitrage.brokerFee, d.arbitrage.brokerFee, 'percent'),
      cargo: num(arbitrage.cargo, d.arbitrage.cargo, 'cargo'),
      haulCost: num(arbitrage.haulCost, d.arbitrage.haulCost, 'isk'),
      budget: num(arbitrage.budget, d.arbitrage.budget, 'isk'),
      minMargin: num(arbitrage.minMargin, d.arbitrage.minMargin, 'margin'),
    },
  };
}

export function readChartSettings(): ChartSettings {
  try {
    const raw = localStorage.getItem(SETTINGS_STORAGE_KEY);
    return sanitizeChartSettings(raw ? JSON.parse(raw) : undefined);
  } catch {
    return defaultChartSettings();
  }
}

export function writeChartSettings(settings: ChartSettings): void {
  try {
    localStorage.setItem(SETTINGS_STORAGE_KEY, JSON.stringify(settings));
  } catch {
    // 忽略配额/隐私模式错误
  }
}
