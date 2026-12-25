import { describe, expect, it } from 'vitest';
import {
  badgeNames,
  badgePath,
  isUnpublishedBadge,
  classicPath,
  classicResult,
  composePath,
  compositionQuery,
  htmlImage,
  isDrawable,
  markdownImage,
  parseComposition,
  type Composition,
} from '../composition';
import { probeService } from '../service';

const make = (over: Partial<Composition> = {}): Composition => ({
  size: 64,
  icon: 587,
  badges: {},
  ...over,
});

describe('图标组合的地址', () => {
  it('原有链接能表示的组合用原有链接', () => {
    expect(classicPath(make(), false)).toBe('/clean/587_64.png');
    const look = make({
      background: 'bpc',
      overlay: 'bpc',
      badges: { meta: { set: 'new', name: 't2' }, clone: { set: 'new', name: 'omega' } },
    });
    expect(classicPath(look, false)).toBe(
      '/clean/587_64_bpc.png?add=meta-t2,clone-omega&badges=new',
    );
  });

  it('只有一层、混用两套角标、没有图标、给蓝图再加背景：只能用自由组合接口', () => {
    const badges: Composition['badges'] = {
      meta: { set: 'old', name: 't2' },
      module: { set: 'new', name: 'rig' },
    };
    expect(classicPath(make({ background: 'bpo' }), false)).toBeUndefined();
    expect(classicPath(make({ badges }), false)).toBeUndefined();
    expect(classicPath(make({ icon: undefined, background: 'bpo' }), false)).toBeUndefined();
    expect(classicPath(make({ background: 'bpo', overlay: 'bpo' }), true)).toBeUndefined();
    expect(composePath(make({ background: 'bpo', badges }))).toBe(
      '/compose/64.png?icon=587&background=bpo&badges=old:meta-t2,new:module-rig',
    );
  });

  it('服务没有自由组合接口时：只选了一层就补上另一层，用原有链接出图', () => {
    const query = { icon: '34', background: 'bpo', badges: 'old:meta-t2', size: '64' };
    expect(classicResult(parseComposition(query), false)).toEqual({
      path: '/clean/34_64_bpo.png?add=meta-t2&badges=old',
      added: 'overlay',
      blocked: [],
    });
    expect(classicResult(make({ overlay: 'bpc' }), false)).toEqual({
      path: '/clean/587_64_bpc.png',
      added: 'background',
      blocked: [],
    });
    expect(classicResult(make({ background: 'bpo', overlay: 'bpo' }), false)).toEqual({
      path: '/clean/587_64_bpo.png',
      blocked: [],
    });
    expect(classicResult(make(), true)).toEqual({ path: '/clean/587_64.png', blocked: [] });
  });

  it('服务没有自由组合接口时：做不到的写明是哪几项', () => {
    const badges: Composition['badges'] = {
      meta: { set: 'old', name: 't2' },
      module: { set: 'new', name: 'rig' },
    };
    const blocked = (over: Partial<Composition>, own = false) =>
      classicResult(make(over), own).blocked;
    expect(blocked({ icon: undefined, background: 'bpo' })).toEqual(['noIcon']);
    expect(blocked({ background: 'bpo' }, true)).toEqual(['ownBackground']);
    expect(blocked({ background: 'bpo', overlay: 'bpc', badges })).toEqual([
      'mixedLayers',
      'mixedBadges',
    ]);
  });

  it('蓝图拷贝图用原有的 _bpc 链接，可以加角标，不能再加图层或混用两套角标', () => {
    const copy = make({ icon: 691, copy: true });
    expect(classicPath(copy, true)).toBe('/clean/691_64_bpc.png');
    const badges: Composition['badges'] = { meta: { set: 'new', name: 't2' } };
    expect(classicResult({ ...copy, badges }, true)).toEqual({
      path: '/clean/691_64_bpc.png?add=meta-t2&badges=new',
      blocked: [],
    });
    expect(classicPath({ ...copy, background: 'bpc', overlay: 'bpc' }, true)).toBeUndefined();
    const mixed = { ...badges, clone: { set: 'old', name: 'alpha' } as const };
    expect(classicResult({ ...copy, overlay: 'bpo', badges: mixed }, true)).toEqual({
      blocked: ['copyLayers', 'mixedBadges'],
    });
  });

  it('画不出东西的组合', () => {
    const badges: Composition['badges'] = { meta: { set: 'old', name: 't1' } };
    expect(isDrawable(make({ icon: undefined }))).toBe(false);
    expect(isDrawable(make({ icon: undefined, badges: { meta: undefined } }))).toBe(false);
    expect(isDrawable(make({ icon: undefined, overlay: 'bpo', badges }))).toBe(false);
    expect(isDrawable(make({ icon: undefined, badges }))).toBe(true);
  });
});

describe('角标', () => {
  it('只选一个角标时给出角标原图的地址，未发布的也一样', () => {
    const path = (query: Record<string, string>) => badgePath(parseComposition(query));
    expect(path({ icon: 'none', badges: 'new:meta-t4' })).toBe('/badges/new/meta-t4.png');
    expect(path({ icon: 'none', badges: 'old:meta-early-t1' })).toBe(
      '/badges/old/meta-early-t1.png',
    );
    expect(path({ icon: 'none', badges: 'new:meta-t4,new:clone-omega' })).toBeUndefined();
    expect(path({ icon: '34', badges: 'new:meta-t4' })).toBeUndefined();
    expect(path({ icon: 'none', background: 'bpo', badges: 'new:meta-t4' })).toBeUndefined();
  });

  it('未发布的角标排在每一行的最后', () => {
    for (const set of ['old', 'new'] as const) {
      const flags = badgeNames(set, 'meta').map(isUnpublishedBadge);
      expect(flags.indexOf(true)).toBeGreaterThan(flags.lastIndexOf(false));
    }
  });

  it('T4 两套都有，最早的科技等级图案只在旧版里', () => {
    expect(badgeNames('new', 'meta')).toContain('t4');
    expect(badgeNames('old', 'meta')).toEqual(expect.arrayContaining(['t4', 'early-t1']));
    expect(badgeNames('new', 'meta')).not.toContain('early-t1');
    const parse = (badges: string) => parseComposition({ badges }).badges.meta;
    expect(parse('old:meta-early-t2')).toEqual({ set: 'old', name: 'early-t2' });
    expect(parse('new:meta-early-t2')).toBeUndefined();
  });
});

describe('页面网址', () => {
  it('来回不变，认不出的值忽略', () => {
    const query = {
      icon: 'none',
      background: 'bpo',
      overlay: 'bpc',
      badges: 'old:meta-structure-t2,new:clone-alpha',
      size: '256',
    };
    expect(compositionQuery(parseComposition(query))).toEqual(query);
    const copy = { icon: '691', look: 'copy', size: '128' };
    expect(compositionQuery(parseComposition(copy))).toEqual(copy);
    const bad = {
      icon: '-3',
      background: 'xl',
      badges: 'old:meta-nope,huge:clone-alpha',
      size: '65',
    };
    expect(compositionQuery(parseComposition(bad))).toEqual({ icon: '2048', size: '128' });
  });
});

describe('代码片段', () => {
  it('转义名称和地址', () => {
    expect(markdownImage('https://i/1.png', 'A [B]')).toBe('![A \\[B\\]](https://i/1.png)');
    expect(htmlImage('https://i/1.png?a=1&b=2', '"X"', 64)).toBe(
      '<img src="https://i/1.png?a=1&amp;b=2" alt="&quot;X&quot;" width="64" height="64">',
    );
  });
});

describe('识别图标服务的版本', () => {
  it('新版、旧版、连不上', async () => {
    const only = (part: string) => async (url: string) => url.includes(part);
    expect(await probeService('https://i', only('/compose/'))).toBe('full');
    expect(await probeService('https://i', only('/34_32.png'))).toBe('classic');
    expect(await probeService('https://i', only('nothing'))).toBe('offline');
  });
});
