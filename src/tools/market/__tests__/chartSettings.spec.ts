import { describe, expect, it } from 'vitest';
import { defaultChartSettings, sanitizeChartSettings } from '../chartSettings';

describe('中心对比的价格口径', () => {
  it('默认：起点卖单最优 → 终点买单最优', () => {
    const { compare } = defaultChartSettings();
    expect(compare.fromBasis).toBe('sellBest');
    expect(compare.toBasis).toBe('buyBest');
  });

  it('保存过的起点/终点口径原样读回，非法值回到默认', () => {
    const settings = sanitizeChartSettings({
      compare: { fromBasis: 'sellFivePercent', toBasis: 'junk' },
    });
    expect(settings.compare.fromBasis).toBe('sellFivePercent');
    expect(settings.compare.toBasis).toBe('buyBest');
  });

  it('迁移旧设置：直接成交保持卖单→买单，挂单模式两端都用卖单，沿用旧的最优价/5% 价', () => {
    const instant = sanitizeChartSettings({
      compare: { quoteBasis: 'fivePercent' },
      arbitrage: { mode: 'instant' },
    });
    expect([instant.compare.fromBasis, instant.compare.toBasis]).toEqual(['sellBest', 'buyBest']);

    const list = sanitizeChartSettings({
      compare: { quoteBasis: 'fivePercent' },
      arbitrage: { mode: 'list' },
    });
    expect([list.compare.fromBasis, list.compare.toBasis]).toEqual([
      'sellFivePercent',
      'sellFivePercent',
    ]);
  });
});
