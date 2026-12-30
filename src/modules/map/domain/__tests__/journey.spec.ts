/** 从一个星系移到另一个：两头接得上，途中不甩出画面，连线转过去不跳 */
import { expect, it } from 'vitest';
import { journeyMs, journeyPose, landed, LAND_FROM, planJourney, swing } from '../journey';
import { FLAT_SCALE } from '../sky';

const LY = 9.46e15;
const lens = { focal: 1000, short: 600, lightYear: LY };
const from = { at: [0, 0, 0], flat: [0, 0], distance: 1e13, scale: FLAT_SCALE } as const;
const to = { at: [3, 0, 4], flat: [3, 4] } as const;
const path = planJourney(from, to, lens);
const home = 2e13;
/** 准时到的数据：LAND_FROM 开始靠近 */
const at = (t: number) =>
  journeyPose(path, t, t < LAND_FROM ? undefined : { t: t - LAND_FROM, distance: home });

it('从现在的画面出发，正好停在目标刚打开时的样子', () => {
  expect(at(0)).toEqual(from);
  const end = at(1);
  expect(landed(1 - LAND_FROM)).toBe(true);
  expect(end.at).toEqual([3, 0, 4]);
  expect(end.flat).toEqual([3, 4]);
  expect(end.distance / home).toBeCloseTo(1);
  expect(end.scale).toBeCloseTo(FLAT_SCALE);
});

it('最远处两个星系隔画面的三成', () => {
  expect((5 * LY * lens.focal) / path.peak.distance).toBeCloseTo(180);
});

it('看得见的那一头不甩出画面：出发的先缩成一点，到了的从中间展开', () => {
  /** 途中这一段里，一个星系离画面中间最远多少像素 */
  const farthest = (from: number, to: number, x: number, z: number) => {
    const gaps = Array.from({ length: 56 }, (_, i) => {
      const pose = at(from + ((to - from) * i) / 55);
      const gap = Math.hypot(x - pose.at[0], z - pose.at[2]) * LY;
      return (gap * lens.focal) / pose.distance;
    });
    return Math.max(...gaps);
  };
  expect(farthest(0, 0.55, 0, 0)).toBeLessThan(181);
  expect(farthest(0.55, 1, 3, 4)).toBeLessThan(181);
});

it('每一帧都接得上：远近和位置没有突然的一步', () => {
  let last = at(0);
  for (let i = 1; i <= 400; i++) {
    const pose = at(i / 400);
    expect(Math.abs(Math.log(pose.distance / last.distance))).toBeLessThan(0.25);
    expect(Math.abs(pose.at[0] - last.at[0])).toBeLessThan(0.08);
    last = pose;
  }
});

it('数据没到就停在最远处，到了再接着走', () => {
  const wait = journeyPose(path, 3);
  expect(wait.at).toEqual([3, 0, 4]);
  expect(wait.distance).toBeCloseTo(path.peak.distance, -10);
  expect(journeyPose(path, 3, { t: 0, distance: home })).toEqual(wait);
});

it('越远越久，不到 1 秒', () => {
  expect(journeyMs(1)).toBeLessThan(journeyMs(8));
  expect(journeyMs(500)).toBe(1000);
});

it('连线沿着弧转过去，长度不会缩到星门上', () => {
  const gate = [1, 0, 0] as const;
  const [a, b] = [[11, 0, 0] as const, [1, 0, -10] as const];
  expect(swing(gate, a, b, 0)).toEqual(a);
  expect(swing(gate, a, b, 1)).toEqual(b);
  const middle = swing(gate, a, b, 0.5);
  expect(Math.hypot(middle[0] - 1, middle[2])).toBeCloseTo(10);
  expect(middle[0] - 1).toBeCloseTo(-middle[2]);
});
