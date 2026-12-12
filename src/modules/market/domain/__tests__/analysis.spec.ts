// @vitest-environment jsdom
import { beforeEach, describe, expect, it } from 'vitest';
import type { HistoryEntry } from '@/core/capabilities/prices/source';
import { analyseHistory, analysisToCsv } from '../analysis';
import {
  defaultChartSettings,
  readChartSettings,
  sanitizeChartSettings,
  SETTINGS_STORAGE_KEY,
  writeChartSettings,
} from '../chartSettings';
import { liquidityOf, weightShares } from '../liquidity';

/** 40 天，缺第 36 天（2026-02-05） */
const history: HistoryEntry[] = Array.from({ length: 40 }, (_, index) => ({
  date: new Date(Date.UTC(2026, 0, 1 + index)).toISOString().slice(0, 10),
  average: 100,
  highest: 110,
  lowest: 90,
  volume: 1000,
  orderCount: 10,
})).filter((_, index) => index !== 35);

describe('analyseHistory', () => {
  it('用全部历史算指标再裁切范围，缺失日留空', () => {
    const analysis = analyseHistory(history, { ...defaultChartSettings(), range: '7' });
    expect(analysis.rows).toHaveLength(7);
    expect(analysis.lines).toEqual(['ma0', 'ma1']);
    expect(analysis.rows[0]!.values.ma1).toBe(100);
    const gap = analysis.rows.find((row) => row.date === '2026-02-05')!;
    expect(gap).toMatchObject({ entry: undefined, price: undefined, values: {} });
  });

  it('CSV 只含有成交的日子和打开的指标', () => {
    const csv = analysisToCsv(
      analyseHistory(history, { ...defaultChartSettings(), range: '7' }),
    ).trim();
    const lines = csv.split('\n');
    expect(lines[0]).toBe('date,average,highest,lowest,volume,order_count,ma0,ma1');
    expect(lines).toHaveLength(7);
  });
});

describe('设置', () => {
  beforeEach(() => localStorage.clear());

  it('缺项、错类型回默认值，越界数字夹到范围内', () => {
    const settings = sanitizeChartSettings({
      range: '5',
      logScale: 'yes',
      ma: [{ period: 100000 }],
      compare: { hubs: ['hek', 'nowhere'] },
    });
    expect(settings.range).toBe('90');
    expect(settings.logScale).toBe(false);
    expect(settings.ma[0]).toEqual({ enabled: true, type: 'sma', period: 400 });
    expect(settings.compare.hubs).toEqual(['hek']);
    expect(sanitizeChartSettings(null)).toEqual(defaultChartSettings());
  });

  it('写入后能读回，损坏的内容用默认值', () => {
    const settings = defaultChartSettings();
    settings.bollinger.enabled = true;
    writeChartSettings(settings);
    expect(readChartSettings()).toEqual(settings);
    localStorage.setItem(SETTINGS_STORAGE_KEY, '{');
    expect(readChartSettings()).toEqual(defaultChartSettings());
  });
});

describe('流动性评分', () => {
  it('按窗口计算日均与活跃天数', () => {
    const result = liquidityOf(history, 10, 0);
    expect(result.activeDays).toBe(9);
    expect(result.dailyVolume).toBe(900);
    expect(result.score).toBeGreaterThan(0);
    expect(result.score).toBeLessThanOrEqual(100);
  });

  it('默认权重是 40/20/20/20，按总和归一化', () => {
    const weights = defaultChartSettings().liquidity.weights;
    expect(weightShares(weights)).toEqual({ turnover: 40, orders: 20, activity: 20, spread: 20 });
    const doubled = { turnover: 80, orders: 40, activity: 40, spread: 40 };
    expect(liquidityOf(history, 10, 10, undefined, doubled).score).toBe(
      liquidityOf(history, 10, 10).score,
    );
  });

  it('只给一项权重时分数就是该项；缺价差时该项不参与', () => {
    const only = { turnover: 0, orders: 0, activity: 100, spread: 0 };
    expect(liquidityOf(history, 10, 10, undefined, only).score).toBe(90);
    const spreadOnly = { turnover: 0, orders: 0, activity: 0, spread: 5 };
    expect(liquidityOf(history, 10, 10, undefined, spreadOnly).score).toBe(80);
    expect(liquidityOf(history, 10, undefined, undefined, spreadOnly).score).toBeUndefined();
  });

  it('权重随设置保存，越界夹到范围内，旧设置补默认值', () => {
    const settings = defaultChartSettings();
    settings.liquidity.weights.turnover = 70;
    writeChartSettings(settings);
    expect(readChartSettings().liquidity.weights.turnover).toBe(70);
    const loaded = sanitizeChartSettings({ liquidity: { weights: { orders: -5, spread: 500 } } });
    expect(loaded.liquidity.weights).toEqual({
      turnover: 40,
      orders: 0,
      activity: 20,
      spread: 100,
    });
    const old = sanitizeChartSettings({ liquidity: { window: 60 } });
    expect(old.liquidity.weights.activity).toBe(20);
  });

  it('没有数据是 0 分；价差越大分越低', () => {
    expect(liquidityOf([], 30).score).toBe(0);
    expect(liquidityOf(history, 10, 50).score).toBeLessThan(liquidityOf(history, 10).score!);
  });
});
