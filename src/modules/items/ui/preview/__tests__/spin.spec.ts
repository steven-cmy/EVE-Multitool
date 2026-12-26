import { describe, expect, it } from 'vitest';
import { angleBetween, Glide, Spin, TurnCounter } from '../spin';

/** 一直走到停下来，返回一共转了多少、用了多久（毫秒） */
const coast = (spin: Spin, from: number) => {
  let turned = 0;
  let now = from;
  while (spin.moving && now < from + 5000) turned += spin.step((now += 16))[0];
  return { turned, ms: now - from };
};

describe('镜头惯性', () => {
  it('松手后接着往同一边转，渐渐停下', () => {
    const spin = new Spin();
    spin.hold([0, 1], 0);
    spin.drag([0.1, 1], 20);
    spin.drag([0.2, 1], 40);
    spin.release(45);
    const { turned, ms } = coast(spin, 45);
    // 每秒 5 弧度，按 0.2 秒衰减
    expect(turned).toBeCloseTo(1, 1);
    expect(ms).toBeGreaterThan(400);
    expect(ms).toBeLessThan(1500);
  });

  it('松手前已经停住、只是点一下，都不转', () => {
    const spin = new Spin();
    spin.hold([0, 1], 0);
    spin.drag([0.2, 1], 20);
    spin.release(200);
    expect(spin.moving).toBe(false);
    spin.hold([0.2, 1], 300);
    spin.release(310);
    expect(spin.moving).toBe(false);
  });

  it('再按下就停住', () => {
    const spin = new Spin();
    spin.hold([0, 1], 0);
    spin.drag([0.2, 1], 20);
    spin.release(20);
    expect(spin.moving).toBe(true);
    spin.hold([0.3, 1], 30);
    expect(spin.moving).toBe(false);
  });

  it('滚轮分几帧走完，总量不变；往回滚马上掉头', () => {
    const glide = new Glide();
    glide.push(100, 0);
    let sum = 0;
    for (let now = 16; glide.moving; now += 16) sum += glide.step(now);
    expect(sum).toBeCloseTo(100);
    glide.push(100, 1000);
    glide.push(-50, 1001);
    expect(glide.step(1017)).toBeLessThan(0);
  });
});

describe('转船计数', () => {
  it('跨过正负 180° 时走近的一边', () => {
    expect(angleBetween(3.1, -3.1)).toBeCloseTo(2 * Math.PI - 6.2);
    expect(angleBetween(-3.1, 3.1)).toBeCloseTo(6.2 - 2 * Math.PI);
  });

  it('不分方向，都往上加', () => {
    const counter = new TurnCounter();
    for (let i = 0; i < 36; i++) counter.add(Math.PI / 18);
    expect(counter.turns).toBe(1);
    for (let i = 0; i < 36; i++) counter.add(-Math.PI / 18);
    expect(counter.turns).toBe(2);
  });
});
