import { describe, expect, it } from 'vitest';
import { newBin, type SecondBin } from '../bins';
import { buildSeries, detectDry } from '../energy';

const bin = (t: number, ctl: SecondBin['ctl'] = [], patch: Partial<SecondBin> = {}): SecondBin => ({ ...newBin('c1', t, t), ctl, ...patch });
const neut = (n: number, gj: number, other = 'Rat') => ({ dir: 'out' as const, type: 'neut' as const, other, n, gj });

describe('buildSeries', () => {
  it('空输入没有序列', () => expect(buildSeries([])).toBeUndefined());

  it('按秒叠加并做滚动平均，缺的秒当 0', () => {
    const s = buildSeries([bin(100, [neut(1, 300)], { dmgOut: { A: 100 } }), bin(104, [], { dmgOut: { A: 100 }, capOut: 50 })], 4)!;
    expect(s.t0).toBe(100);
    expect(s.values.dmgOut).toHaveLength(5);
    expect(s.values.dmgOut[4]).toBe(25); // (0+0+0+100)/4 在 t=104 的窗口 101..104
    expect(s.values.neutOut[0]).toBe(300);
    expect(s.values.capOut[4]).toBe(12.5);
  });

  it('点数过多时降采样', () => {
    const bins = Array.from({ length: 3000 }, (_, i) => bin(i, [], { dmgOut: { A: 10 } }));
    const s = buildSeries(bins, 10, 600)!;
    expect(s.step).toBe(5);
    expect(s.values.dmgOut.length).toBeLessThanOrEqual(600);
    expect(s.values.dmgOut[100]).toBeCloseTo(10);
  });
});

describe('detectDry', () => {
  const full = Array.from({ length: 4 }, (_, i) => bin(10 + i * 4, [neut(1, 360, 'Big')]));
  const dry = Array.from({ length: 5 }, (_, i) => bin(100 + i * 4, [neut(1, 0, 'Rat')]));

  it('每周期量为 0 时给出毁空警告，满额的目标不报', () => {
    const w = detectDry([...full, ...dry]);
    expect(w).toHaveLength(1);
    expect(w[0]).toMatchObject({ other: 'Rat', type: 'neut', zero: true, full: 360 });
    expect(w[0].start).toBe(108 * 1000); // 第 3 个周期（t=108）才凑够 3 次
  });

  it('接近 0（低于满额的 5%）也报，略高则不报', () => {
    const low = Array.from({ length: 4 }, (_, i) => bin(100 + i * 4, [neut(1, 10, 'Rat')]));
    expect(detectDry([...full, ...low])).toHaveLength(1);
    const ok = Array.from({ length: 4 }, (_, i) => bin(100 + i * 4, [neut(1, 40, 'Rat')]));
    expect(detectDry([...full, ...ok])).toHaveLength(0);
  });

  it('周期数不足时不报，阈值可配置', () => {
    expect(detectDry([...full, bin(100, [neut(1, 0, 'Rat')]), bin(104, [neut(1, 0, 'Rat')])])).toHaveLength(0);
    const w = detectDry([...full, bin(100, [neut(1, 0, 'Rat')]), bin(104, [neut(1, 0, 'Rat')])], { ratio: 0.05, minCycles: 2, windowSec: 12, gapSec: 12 });
    expect(w).toHaveLength(1);
  });

  it('入向毁电不算，间隔过大的两段分开', () => {
    expect(detectDry([bin(1, [{ dir: 'in', type: 'neut', other: 'Rat', n: 3, gj: 0 }])])).toHaveLength(0);
    const a = Array.from({ length: 3 }, (_, i) => bin(100 + i, [neut(1, 0)]));
    const b = Array.from({ length: 3 }, (_, i) => bin(200 + i, [neut(1, 0)]));
    expect(detectDry([...full, ...a, ...b])).toHaveLength(2);
  });
});

describe('seriesFromRoom', () => {
  it('按秒向前填充，并把电容速率放进对应曲线', async () => {
    const { seriesFromRoom } = await import('../energy');
    const s = seriesFromRoom([
      { t: 100, dps: 50, hps: 5, cap: [1, 2, 3, 4, 5, 6] },
      { t: 103, dps: 80, hps: 7, cap: [9, 0, 0, 0, 0, 0] },
    ])!;
    expect(s.values.dmgOut).toEqual([50, 50, 50, 80]);
    expect(s.values.neutOut).toEqual([1, 1, 1, 9]);
    expect(s.values.capIn[0]).toBe(6);
    expect(seriesFromRoom([])).toBeUndefined();
  });
});
