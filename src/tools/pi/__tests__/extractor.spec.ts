import { describe, expect, it } from 'vitest';
import { cycleCount, cycleYield, cycleYields, decayOnlyYield, programSummary } from '../extractor';

/**
 * 参照值：开发者文档示例（qty 6965、周期 30 分钟、时长 171000 秒 = 95 个周期）
 * 用文档里的 Python 公式（decay 0.012、noise 0.8）独立计算，取前几个周期的 floor。
 * 计算脚本见提交说明：math.cos / pow 逐字照抄文档。
 */
const reference = (qty: number, cycleTime: number, i: number) => {
  const barWidth = cycleTime / 900;
  const t = (i + 0.5) * barWidth;
  const decay = qty / (1 + t * 0.012);
  const phase = Math.pow(qty, 0.7);
  const s = Math.max((Math.cos(phase + t * (1 / 12)) + Math.cos(phase / 2 + t * 0.2) + Math.cos(t * 0.5)) / 3, 0);
  return Math.floor(barWidth * decay * (1 + 0.8 * s));
};

describe('提取器模型（开发者文档公式）', () => {
  it('周期数 = floor(时长 / 周期)：文档示例 171000 / 1800 = 95', () => {
    expect(cycleCount(171000, 1800)).toBe(95);
    expect(cycleCount(0, 1800)).toBe(0);
  });

  it('逐周期与文档公式一致', () => {
    const ours = cycleYields(6965, 1800, 95);
    expect(ours).toHaveLength(95);
    ours.forEach((value, i) => expect(value).toBe(reference(6965, 1800, i)));
  });

  it('固定值快照（文档公式手算：第 0 个周期 t=1，decay=6965/1.012）', () => {
    // barWidth=2，t=1；decayValue = 6882.411…；sin 项：cos(6965^0.7 + 1/12) 等
    expect(decayOnlyYield(6965, 1800, 0)).toBe(Math.floor(2 * (6965 / 1.012)));
    expect(cycleYield(6965, 1800, 0)).toBeGreaterThanOrEqual(decayOnlyYield(6965, 1800, 0));
    expect(cycleYield(6965, 1800, 0)).toBeLessThanOrEqual(Math.floor(2 * (6965 / 1.012) * 1.8));
  });

  it('产量随周期总体衰减，且在 [衰减下界, 衰减×1.8] 之间', () => {
    const ys = cycleYields(6965, 1800, 95);
    ys.forEach((y, i) => {
      expect(y).toBeGreaterThanOrEqual(decayOnlyYield(6965, 1800, i));
      expect(y).toBeLessThanOrEqual(Math.floor((2 * 6965) / (1 + (i + 0.5) * 2 * 0.012) * 1.8));
    });
    const first = ys.slice(0, 10).reduce((a, b) => a + b, 0);
    const last = ys.slice(-10).reduce((a, b) => a + b, 0);
    expect(last).toBeLessThan(first);
  });

  it('程序汇总：总量、均值、下界 ≤ 总量 ≤ 上界；头数线性放大', () => {
    const one = programSummary({ qtyPerCycle: 6965, cycleTimeSeconds: 1800, durationSeconds: 171000 });
    expect(one.cycles).toBe(95);
    expect(one.total).toBe(one.perCycle.reduce((a, b) => a + b, 0));
    expect(one.totalLow).toBeLessThanOrEqual(one.total);
    expect(one.total).toBeLessThanOrEqual(one.totalHigh);
    expect(one.perHour).toBeCloseTo(one.total / (95 * 0.5));
    expect(one.endPerHour).toBeLessThan(one.startPerHour * 1.8);
    const five = programSummary({ qtyPerCycle: 6965, cycleTimeSeconds: 1800, durationSeconds: 171000, heads: 5 });
    expect(five.total).toBe(one.total * 5);
  });

  it('无效输入给 0', () => {
    expect(cycleYield(0, 1800, 0)).toBe(0);
    expect(programSummary({ qtyPerCycle: 100, cycleTimeSeconds: 0, durationSeconds: 100 }).total).toBe(0);
  });
});
