/** 从一个星系移到另一个：两边一起滑，途中不断开，连线转过去不跳 */
import { expect, it } from 'vitest';
import { planSlide, slidePose } from '@/shared/orbit/slide';
import { journeyMs, skyOnWay, swing } from '../journey';

const view = { width: 800, height: 600 };
const steps = Array.from({ length: 101 }, (_, i) => i / 100);

it('朝目标的方向滑：两边隔着一整个画面，走到一半时各看得见一半', () => {
  for (const toward of [
    [1, 0],
    [0, -3],
    [2, 2],
    [-5, 1],
  ] as const) {
    const slide = planSlide(toward, view)!;
    const { old, next } = slidePose(slide, 0.5);
    const turn = toward[0] * next.at[1] - toward[1] * next.at[0];
    expect(turn).toBeCloseTo(0);
    expect(toward[0] * next.at[0] + toward[1] * next.at[1]).toBeGreaterThan(0);
    // 两个中心正好都在画面边上
    const edge = Math.max(Math.abs(next.at[0]) / 400, Math.abs(next.at[1]) / 300);
    expect(edge).toBeCloseTo(1);
    expect(old.at[0]).toBeCloseTo(-next.at[0]);
    expect(old.at[1]).toBeCloseTo(-next.at[1]);
  }
});

it('远近只差一点，每一帧都接得上，最后停在正中间', () => {
  const slide = planSlide([3, 1], view)!;
  let last = slidePose(slide, 0);
  expect(last.old).toEqual({ at: [-0, -0], scale: 1, level: 1, soft: 0 });
  for (const t of steps) {
    const pose = slidePose(slide, t);
    expect(pose.next.zoom).toBeLessThanOrEqual(1.35);
    expect(
      Math.hypot(pose.next.at[0] - last.next.at[0], pose.next.at[1] - last.next.at[1]),
    ).toBeLessThan(15);
    last = pose;
  }
  expect(Math.hypot(...last.next.at)).toBeCloseTo(0);
  expect(last.next).toMatchObject({ zoom: 1, level: 1 });
  expect(last.old.level).toBe(0);
});

it('目标原来就看得见：从那一颗的位置渐渐显出来', () => {
  const slide = planSlide([1, 0], view, [120, 40])!;
  expect(slidePose(slide, 0).next).toMatchObject({ at: [120, 40], level: 0 });
  expect(slidePose(slide, 1).next.level).toBe(1);
  expect(slidePose(slide, 1).old.at[0]).toBeCloseTo(-800);
});

it('没有方向时不滑，不随便挑一边', () => {
  expect(planSlide([0, 0], view)).toBeUndefined();
});

it('背景：近的一路经过，远的只走两头，断开的时候是看不见的', () => {
  expect(skyOnWay([0, 0, 0], [4, 0, 0], 0.5)).toEqual({ at: [2, 0, 0], level: 1 });
  let last = skyOnWay([0, 0, 0], [80, 0, 0], 0);
  expect(last).toEqual({ at: [0, 0, 0], level: 1 });
  /** 位置突然断开时画得最浓的一次 */
  let cut = 0;
  for (const t of steps) {
    const now = skyOnWay([0, 0, 0], [80, 0, 0], t);
    if (Math.abs(now.at[0] - last.at[0]) > 1) cut = Math.max(cut, Math.min(now.level, last.level));
    last = now;
  }
  expect(cut).toBeLessThan(0.1);
  expect(last).toEqual({ at: [80, 0, 0], level: 1 });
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
