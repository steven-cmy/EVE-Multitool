import { describe, expect, it } from 'vitest';
import type { RouteLeg } from '@/shared/route/mixedRoute';
import {
  keepThrough,
  parseShared,
  sharedHops,
  shareText,
  sharedSystems,
  type SharedRoute,
} from '../shareRoute';

const leg = (kind: 'gate' | 'jump', ...systems: number[]): RouteLeg => ({
  kind,
  from: systems[0]!,
  to: systems[systems.length - 1]!,
  systems,
});
const [A, B, C, D, ZARZAKH, HOLE] = [30000001, 30045354, 30002537, 30004759, 30100000, 31002604];
const options = {
  mode: 'avoid' as const,
  ship: 19720,
  calibration: 5,
  conservation: 4,
  freighters: 0,
  align: 39.83,
  speed: 94,
};

describe('分享链接', () => {
  it('写进去再读出来是同一条路线', () => {
    const text = shareText({
      ...options,
      legs: [leg('jump', A, B, C), leg('gate', C, ZARZAKH, D)],
      auto: [C],
      holds: new Map([
        [`${A}>${C}`, [0, 2.5]],
        [`${C}>${D}`, [1]],
      ]),
    })!;
    const shared = parseShared(text) as SharedRoute;
    expect(shared).toEqual({
      ...options,
      auto: [C],
      draft: {
        stops: [A, C, D],
        kinds: ['jump', 'gate'],
        picks: new Map([
          [`${A}>${C}`, [B]],
          [`${C}>${D}`, [ZARZAKH]],
        ]),
        holds: new Map([
          [`${A}>${C}`, [0, 2.5]],
          [`${C}>${D}`, [1]],
        ]),
      },
    });
    expect(sharedSystems(shared.draft)).toEqual([A, B, C, ZARZAKH, D]);
  });
  it('手填了跃迁速度时用版本 3，跳桥也照样写', () => {
    const legs = [leg('gate', A, B, C)];
    const text = shareText({ ...options, auto: [], legs, warp: 4.15, bridges: true })!;
    expect(text.startsWith('3.')).toBe(true);
    expect(parseShared(text)).toMatchObject({ ...options, warp: 4.15, bridges: true });
    const plain = parseShared(shareText({ ...options, auto: [], legs, warp: 1.5 })!);
    expect(plain).toMatchObject({ warp: 1.5, bridges: undefined });
  });
  it('写进了跳桥的链接用新版本号，读得出过门段的每一跳', () => {
    const legs = [leg('gate', A, B, C), leg('jump', C, D)];
    const text = shareText({ ...options, auto: [], legs, bridges: true })!;
    expect(text.startsWith('2.')).toBe(true);
    const shared = parseShared(text) as SharedRoute;
    expect(shared.bridges).toBe(true);
    expect(sharedHops(shared.draft)).toEqual([
      [A, B],
      [B, C],
    ]);
    expect(shareText({ ...options, auto: [], legs })!.startsWith('1.')).toBe(true);
  });
  it('虫洞星系、没选船也行；链接里只有不用转义的字符，80 跳也不超过 300 个字符', () => {
    const plain = { ...options, ship: undefined, align: undefined, speed: undefined, auto: [] };
    const text = shareText({ ...plain, legs: [leg('gate', HOLE, A)] })!;
    expect(parseShared(text)).toMatchObject({ draft: { stops: [HOLE, A] }, ship: undefined });
    const long = Array.from({ length: 81 }, (_, i) => 30045000 + i);
    const url = shareText({ ...options, auto: [], legs: [leg('gate', ...long)] })!;
    expect(encodeURIComponent(url)).toBe(url);
    expect(url.length).toBeLessThan(300);
  });
  it('有走不通的段不能分享', () => {
    expect(
      shareText({ ...options, auto: [], legs: [{ ...leg('gate', A, B), failed: 'path' }] }),
    ).toBe(undefined);
    expect(shareText({ ...options, auto: [], legs: [] })).toBeUndefined();
  });
  it('版本更新的和坏掉的分开说明', () => {
    const text = shareText({ ...options, auto: [], legs: [leg('gate', A, B)] })!;
    expect(parseShared(`4${text.slice(1)}`)).toBe('version');
    for (const bad of [
      '',
      '1',
      'x',
      text.slice(0, -1),
      text.slice(0, -3),
      `${text}.`,
      `${text}-1-2`,
      text.replace('-a', '-z'),
    ])
      expect(parseShared(bad)).toBe('broken');
  });
  it('经过对方要避开的星系时，改成途经点，等待时间跟着走', () => {
    const draft = {
      stops: [1, 4, 7],
      kinds: ['jump' as const, 'gate' as const],
      picks: new Map([
        ['1>4', [2, 3]],
        ['4>7', [5, 6]],
      ]),
      holds: new Map([
        ['1>4', [0, 1, 2]],
        ['4>7', [3]],
      ]),
    };
    const kept = keepThrough(draft, new Set([2, 6]));
    expect(kept).toEqual({
      stops: [1, 2, 4, 6, 7],
      kinds: ['jump', 'jump', 'gate', 'gate'],
      picks: new Map([
        ['2>4', [3]],
        ['4>6', [5]],
      ]),
      holds: new Map([
        ['2>4', [1, 2]],
        ['4>6', [3]],
      ]),
    });
    expect(sharedSystems(kept)).toEqual(sharedSystems(draft));
    expect(keepThrough(draft, new Set())).toEqual(draft);
  });
});
