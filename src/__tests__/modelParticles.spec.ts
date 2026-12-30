// @vitest-environment node
import { describe, expect, it } from 'vitest';
import { withWarp } from '../../scripts/model-preview/rig.mjs';
import type { ParticleEmitter } from '@/modules/items/ui/preview/modelApi';
import { particleColor, ParticleField, particleSize } from '@/modules/items/ui/preview/particles';
import { effectStates } from './liveStates';

const emitter = (more: Partial<ParticleEmitter> = {}): ParticleEmitter => ({
  position: [10, 0, 0],
  direction: [0, 0, 1],
  rate: 20,
  radius: 0,
  angles: [0, 0],
  speed: [5, 5],
  life: [2, 2],
  sizes: [1, 1, 1],
  variance: 0,
  colors: Array(16).fill(1),
  midpoint: 0.5,
  tile: 1,
  drag: 0,
  gravity: 0,
  turbulence: 0,
  frequency: 1,
  spin: 0,
  ...more,
});
const run = (source: ParticleEmitter, seconds: number, field = new ParticleField(() => 0.5)) => {
  for (let i = 0; i < Math.round(seconds * 20); i++) field.step([source], i / 20, 0.05);
  return field.alive;
};

describe('粒子的样子', () => {
  it('大小按三个数的曲线走，每颗最多再大几倍', () => {
    expect([0, 0.5, 1].map((age) => particleSize([2, 5, 10], 0, age, 0))).toEqual([2, 5.5, 10]);
    expect(particleSize([2, 5, 10], 6, 0, 0.5)).toBe(8);
  });

  it('四个颜色平分一生，中点小的前面过得快', () => {
    const colors = [1, 0, 0, 1, 0, 1, 0, 1, 0, 0, 1, 1, 0, 0, 0, 0];
    expect(particleColor(colors, 0.5, 0)).toEqual([1, 0, 0, 1]);
    expect(particleColor(colors, 0.5, 0.5)[1]).toBeCloseTo(0.5);
    expect(particleColor(colors, 0.2, 0.1)[2]).toBeGreaterThan(particleColor(colors, 0.5, 0.1)[2]);
    particleColor(colors, 0.5, 0.99999).forEach((value) => expect(value).toBeCloseTo(0, 2));
  });
});

describe('粒子的运动', () => {
  it('按每秒的数量发射，活够了就消失', () => {
    expect(run(emitter(), 1).length).toBe(20);
    expect(run(emitter(), 5).length).toBeLessThanOrEqual(41);
    expect(run(emitter({ rate: 0 }), 1)).toEqual([]);
    expect(run(emitter({ shown: false }), 1)).toEqual([]);
  });

  it('发射器在动时按走了多远冒，沿路排开；一次走太远的是换了地方，不冒', () => {
    const trail = { density: 2, densest: 100, farthest: 50, carry: 0 };
    const field = new ParticleField(() => 0.5);
    const at = (x: number) =>
      field.step([emitter({ rate: 0, speed: [0, 0], position: [x, 0, 0], trail })], 0, 0.05);
    at(0);
    expect(field.alive).toHaveLength(0);
    at(5);
    expect(field.alive.map(({ position }) => position.x)).toEqual(
      [1, 2, 3, 4, 5, 6, 7, 8, 9, 10].map((n) => n / 2),
    );
    at(500);
    expect(field.alive).toHaveLength(10);
  });

  it('一个发射器占不满全部名额，给别的留地方', () => {
    const field = new ParticleField(() => 0.5);
    const busy = emitter({ rate: 1e5 });
    for (let i = 0; i < 5; i++) field.step([busy, emitter({ rate: 40 })], 0, 0.05);
    expect(field.alive.filter(({ owner }) => owner === 0)).toHaveLength(2500);
    expect(field.alive.filter(({ owner }) => owner === 1)).toHaveLength(10);
  });

  it('沿发射方向飞；吸引点强度是负数时往外推', () => {
    const [first] = run(emitter(), 1);
    expect(first!.position.x).toBeCloseTo(10);
    expect(first!.position.z).toBeGreaterThan(4);
    const pushed = emitter({ attractor: { position: [20, 0, 0], strength: -5 } });
    expect(run(pushed, 1)[0]!.position.x).toBeLessThan(10);
  });
});

describe('配方里的发射器', () => {
  const source = {
    objects: [
      {
        _type: 'EveChildParticleSystem',
        translation: [0, 0, 100],
        scaling: [2, 2, 2],
        particleEmitters: [
          {
            _type: 'Tr2GpuUniqueEmitter',
            rate: 8,
            position: [1, 0, 0],
            direction: [0, 1, 0],
            maxSpeed: 3,
            sizes: [1, 2, 3],
            color0: [1, 0.5, 0, 1],
          },
          { _type: 'Tr2GpuUniqueEmitter', maxSpeed: 3, color0: [1, 1, 1, 1] },
          { _type: 'Tr2GpuUniqueEmitter', rate: 3, color0: [0.01, 0.01, 0.01, 0.5] },
        ],
      },
    ],
  };
  const read = (set: object) =>
    effectStates([{ tree: set }], {}, { colorSet: {} }, new Set(['primary'])).still.emitters;

  it('位置跟着上级变换，不冒的和只有黑烟的去掉，没写的是 0', () => {
    const [only, ...rest] = read(source);
    expect(rest).toEqual([]);
    expect(only).toMatchObject({ rate: 8, position: [2, 0, 100], speed: [0, 3], drag: 0 });
    // 没写 scaledByParent 的大小不跟着缩放
    expect(only!.sizes).toEqual([1, 2, 3]);
    expect(only!.colors.slice(0, 5)).toEqual([1, 0.5, 0, 1, 0]);
  });
});

describe('没有跃迁动画的船', () => {
  it('补上三段，已有的动画不改', () => {
    expect(Object.keys(withWarp().clips)).toEqual(['normal>warp', 'warp', 'warp>normal']);
    const clip = { duration: 3, tracks: [] };
    const spinning = { bones: [], bindings: [], clips: { normal: clip, layer: clip } };
    expect(Object.keys(withWarp(spinning).clips).slice(0, 2)).toEqual(['normal', 'layer']);
    const whole = { ...spinning, clips: { 'normal>warp': clip, warp: clip, 'warp>normal': clip } };
    expect(withWarp(whole)).toBe(whole);
  });
});
