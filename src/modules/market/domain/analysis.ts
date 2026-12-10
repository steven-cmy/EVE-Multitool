/**
 * 把历史和设置变成图表要画的数据。图表组件和 CSV 导出共用这一份结果。
 * 指标先用**全部历史**算，再按时间范围裁切，所以窗口开头就有值。
 */
import type { HistoryEntry } from '@/core/capabilities/prices/source';
import type { ChartSettings } from './chartSettings';
import {
  bollinger,
  calendarDays,
  channel,
  dailyRange,
  metricOf,
  movingAverage,
  priceOf,
  rangeStart,
  sma,
  trimSpikes,
  volatility,
  volumeMarks,
  type Series,
  type VolumeMark,
} from './indicators';

export type LineKey =
  | 'ma0'
  | 'ma1'
  | 'ma2'
  | 'bollingerUpper'
  | 'bollingerMiddle'
  | 'bollingerLower'
  | 'channelUpper'
  | 'channelLower'
  | 'volumeMa'
  | 'volatility'
  | 'dailyRange';

export interface AnalysisRow {
  date: string;
  /** 没有成交的日子是 undefined */
  entry: HistoryEntry | undefined;
  /** 指标取价口径下的当日价格 */
  price: number | undefined;
  /** 成交量副图当前指标的值 */
  metric: number | undefined;
  values: Partial<Record<LineKey, number>>;
}

export interface Analysis {
  rows: AnalysisRow[];
  /** 打开的指标，按显示顺序 */
  lines: LineKey[];
  marks: VolumeMark[];
}

export function analyseHistory(history: HistoryEntry[], settings: ChartSettings): Analysis {
  const sorted = [...history].sort((a, b) => a.date.localeCompare(b.date));
  const entries = settings.trimSpikes ? trimSpikes(sorted, settings.spikeFactor) : sorted;
  const prices = entries.map((entry) => priceOf(entry, settings.priceBasis));
  const series = new Map<LineKey, Series>();

  settings.ma.forEach((item, index) => {
    if (item.enabled) {
      series.set(`ma${index}` as LineKey, movingAverage(prices, item.period, item.type));
    }
  });
  if (settings.bollinger.enabled) {
    const bands = bollinger(prices, settings.bollinger.period, settings.bollinger.multiplier);
    series.set('bollingerUpper', bands.upper);
    series.set('bollingerMiddle', bands.middle);
    series.set('bollingerLower', bands.lower);
  }
  if (settings.channel.enabled) {
    const bands = channel(entries, settings.channel.period);
    series.set('channelUpper', bands.upper);
    series.set('channelLower', bands.lower);
  }
  if (settings.volume.enabled && settings.volume.maEnabled) {
    series.set(
      'volumeMa',
      sma(
        entries.map((entry) => metricOf(entry, settings.volume.metric)),
        settings.volume.maPeriod,
      ),
    );
  }
  if (settings.volatility.enabled) {
    series.set(
      'volatility',
      volatility(prices, settings.volatility.window, settings.volatility.annualized),
    );
  }
  if (settings.dailyRange.enabled) {
    series.set('dailyRange', dailyRange(entries));
  }

  const from = rangeStart(entries, settings.range);
  const to = entries[entries.length - 1]?.date ?? '';
  const lines = [...series.keys()];

  const rows = calendarDays(entries, from, to).map(({ date, index }): AnalysisRow => {
    const entry = index === undefined ? undefined : entries[index];
    const values: AnalysisRow['values'] = {};
    if (index !== undefined) {
      for (const key of lines) {
        const value = series.get(key)![index];
        if (value !== undefined) {
          values[key] = value;
        }
      }
    }
    return {
      date,
      entry,
      price: index === undefined ? undefined : prices[index],
      metric: entry ? metricOf(entry, settings.volume.metric) : undefined,
      values,
    };
  });

  const marks = settings.markers.enabled
    ? volumeMarks(entries, settings.markers.window, settings.markers.multiplier).filter(
        (mark) => mark.date >= from,
      )
    : [];

  return { rows, lines, marks };
}

/** 当前范围内有成交的日子导出成 CSV（打开的指标各占一列） */
export function analysisToCsv(analysis: Analysis): string {
  const header = [
    'date',
    'average',
    'highest',
    'lowest',
    'volume',
    'order_count',
    ...analysis.lines,
  ];
  const body = analysis.rows
    .filter((row) => row.entry)
    .map((row) => {
      const entry = row.entry!;
      return [
        row.date,
        entry.average,
        entry.highest,
        entry.lowest,
        entry.volume,
        entry.orderCount,
        ...analysis.lines.map((key) => row.values[key] ?? ''),
      ].join(',');
    });
  return [header.join(','), ...body].join('\n') + '\n';
}
