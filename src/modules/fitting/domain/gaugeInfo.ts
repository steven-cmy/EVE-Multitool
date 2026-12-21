export type GaugeResource = 'cpu' | 'power' | 'calibration';

const UNIT: Record<GaugeResource, string> = { cpu: ' tf', power: ' MW', calibration: '' };

/** CPU 和电网保留 1 位小数加单位，校准值取整 */
export const gaugeValue = (key: GaugeResource, value: number): string =>
  `${value.toFixed(key === 'calibration' ? 0 : 1)}${UNIT[key]}`;

/** 带正负号的变化量 */
export const gaugeDelta = (key: GaugeResource, delta: number): string =>
  `${delta < 0 ? '−' : '+'}${gaugeValue(key, Math.abs(delta))}`;

export function gaugeInfo(key: GaugeResource, used: number, total: number) {
  const over = used > total + 1e-9;
  return {
    over,
    used: gaugeValue(key, used),
    total: gaugeValue(key, total),
    rest: gaugeValue(key, Math.abs(total - used)),
    percent: total > 0 ? `${((used / total) * 100).toFixed(1)}%` : '—',
  };
}
