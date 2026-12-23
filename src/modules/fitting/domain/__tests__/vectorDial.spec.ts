import { describe, expect, it } from 'vitest';
import { defaultGraph, parseGraph } from '../graphSettings';
import { dialFromPoint, normalizeAngle, nudgeAngle, nudgeSpeed } from '../vectorDial';

const before = { angle: 30, speed: 70 };

describe('速度和角度圆盘', () => {
  it('0° 朝右，逆时针为正，圆外按 100%', () => {
    expect(dialFromPoint(1, 0, false, before)).toEqual({ angle: 0, speed: 100 });
    expect(dialFromPoint(0, 0.5, false, before)).toEqual({ angle: 90, speed: 50 });
    expect(dialFromPoint(0, -3, false, before)).toEqual({ angle: -90, speed: 100 });
    expect(dialFromPoint(-0.5, 0, false, before)).toEqual({ angle: 180, speed: 50 });
  });

  it('圆心保留原来的角度', () => {
    expect(dialFromPoint(0, 0, false, before)).toEqual({ angle: 30, speed: 0 });
  });

  it('吸附到 15° 和 5%，速度向下取整', () => {
    const radians = (-66 * Math.PI) / 180;
    const at = [0.53 * Math.cos(radians), 0.53 * Math.sin(radians)] as const;
    expect(dialFromPoint(...at, false, before)).toEqual({ angle: -66, speed: 53 });
    expect(dialFromPoint(...at, true, before)).toEqual({ angle: -60, speed: 50 });
  });

  it('滚轮和键盘按步长走，角度绕回，速度不越界', () => {
    expect([
      nudgeSpeed(53, 10),
      nudgeSpeed(53, -10),
      nudgeSpeed(100, 10),
      nudgeSpeed(0, -5),
    ]).toEqual([60, 50, 100, 0]);
    expect([nudgeAngle(180, 1), nudgeAngle(-66, 15), nudgeAngle(-170, -15)]).toEqual([
      -179, -60, 180,
    ]);
    expect([270, -180, 360, 90].map(normalizeAngle)).toEqual([-90, 180, 0, 90]);
  });

  it('以前存的 0–360° 换成 -180° 到 180°', () => {
    expect(parseGraph({ ...defaultGraph(), attackerAngle: 270 })?.attackerAngle).toBe(-90);
    expect(parseGraph({ ...defaultGraph(), targetAngle: -45 })?.targetAngle).toBe(-45);
  });
});
