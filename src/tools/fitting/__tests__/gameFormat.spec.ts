import { describe, expect, it } from 'vitest';
import {
  capDeltaPercent,
  capacitorStatus,
  clock,
  distanceKm,
  fixedNumber,
  minutesSeconds,
  multiplier,
  remaining,
  seconds2,
  speedMs,
  wholeNumber,
} from '../gameFormat';

describe('gameFormat（游戏截图里的数字）', () => {
  it('固定小数位 + 千位逗号', () => {
    expect(fixedNumber(1576.64)).toBe('1,576.6');
    expect(fixedNumber(408)).toBe('408.0');
    expect(wholeNumber(27462.4)).toBe('27,462');
  });

  it('距离、速度、倍率、时间', () => {
    expect(distanceKm(47500)).toBe('47.50 km');
    expect(distanceKm(720)).toBe('720 m');
    expect(speedMs(1518.66)).toBe('1,518.7 m/s');
    expect(multiplier(0.33664)).toBe('0.3366x');
    expect(seconds2(9.083)).toBe('9.08s');
  });

  it('电容时间格式', () => {
    expect(clock(36)).toBe('00:00:36');
    expect(clock(3725)).toBe('01:02:05');
    expect(minutesSeconds(490)).toBe('8m 10s');
    expect(minutesSeconds(45)).toBe('45s');
  });

  it('电容变化百分比：截图 1237 GJ / 490 s、Δ -26.4 → 约 -417%', () => {
    const percent = capDeltaPercent(-26.4, 1237, 489.6);
    expect(percent).toBeGreaterThan(-419);
    expect(percent).toBeLessThan(-415);
  });

  it('CPU / 电网：剩余为负时标记超出', () => {
    expect(remaining(452, 408)).toEqual({ text: '-44.0/408.0', over: true });
    expect(remaining(1703.4, 1576.6)).toEqual({ text: '-126.8/1,576.6', over: true });
    expect(remaining(100, 408).over).toBe(false);
  });

  it('非数值显示 —', () => {
    expect(fixedNumber(Number.NaN)).toBe('—');
    expect(clock(-1)).toBe('—');
  });

  it('电容状态：depletesIn < 0 表示稳定（可能只有部分稳定）', () => {
    expect(capacitorStatus({ stable: 0, depletesIn: 455 })).toEqual({
      stable: false,
      percent: 0,
      seconds: 455,
    });
    expect(capacitorStatus({ stable: 46.205, depletesIn: -1 })).toEqual({
      stable: true,
      percent: 46.205,
      seconds: -1,
    });
    expect(capacitorStatus({ stable: 100, depletesIn: -1 }).stable).toBe(true);
  });
});
