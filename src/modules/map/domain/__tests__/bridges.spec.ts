import { describe, expect, it } from 'vitest';
import { buildGateGraph } from '@/core/sde/gateRoute';
import { planLegs, type RouteLeg } from '@/shared/route/mixedRoute';
import { NOTHING_TO_AVOID } from '@/shared/route/routeAvoid';
import type { MapSystem } from '@/shared/route/types';
import {
  bridgeProblem,
  bridgesIn,
  bridgesText,
  canUseBridges,
  loadBridges,
  mergeBridges,
  parseBridges,
  saveBridges,
  withBridges,
} from '../bridges';

const names: Record<string, number> = { '1dq1-a': 1, 't5zi-s': 2, 'new caldari': 3, 吉他: 4 };
const idOf = (name: string) => names[name];
const systems = new Map(
  [1, 2, 3, 4].map((id) => [
    id,
    { id, name: String(id), security: -0.5, position: [id * 3, 0, 0] } as unknown as MapSystem,
  ]),
);

describe('跳桥列表', () => {
  it('认得几种箭头、建筑 ID、建筑名和带空格的星系名；认不出的行列出来', () => {
    const text = [
      '# 说明',
      '1DQ1-A » T5ZI-S - Highway',
      '',
      '1034323745897 1DQ1-A --> New Caldari',
      '吉他->1dq1-a [no access]',
      '1DQ1-A\tT5ZI-S',
      '1DQ1-A, T5ZI-S',
      '1DQ1-A',
      '1DQ1-A » ???',
      '1DQ1-A » 1DQ1-A',
    ].join('\n');
    const { bridges, bad } = parseBridges(text, idOf);
    expect(bridges).toEqual([
      { a: 1, b: 2, access: true },
      { a: 1, b: 3, access: true },
      { a: 4, b: 1, access: false },
      { a: 1, b: 2, access: true },
      { a: 1, b: 2, access: true },
    ]);
    expect(bad.map((row) => row.line)).toEqual([8, 9, 10]);
  });

  it('导出的文字能原样读回来', () => {
    const rows = [
      { a: 1, b: 2, access: true },
      { a: 3, b: 4, access: false },
    ];
    const nameOf = (id: number) => Object.keys(names).find((name) => names[name] === id)!;
    expect(parseBridges(bridgesText(rows, nameOf), idOf).bridges).toEqual(rows);
  });

  it('重复的不管方向都只留一条，保留原来的权限', () => {
    const mine = [{ a: 1, b: 2, access: false }];
    const more = [
      { a: 2, b: 1, access: true },
      { a: 3, b: 4, access: true },
      { a: 4, b: 3, access: true },
    ];
    expect(mergeBridges(mine, more)).toEqual({ rows: [mine[0], more[1]], added: 1, kept: 2 });
  });

  it('太远、同一星系两座都提示', () => {
    const [near, far, twice] = [
      { a: 1, b: 2, access: true },
      { a: 1, b: 4, access: true },
      { a: 2, b: 3, access: true },
    ];
    expect(bridgeProblem(near, [near], systems)).toBeUndefined();
    expect(bridgeProblem(far, [far], systems)).toBe('far');
    expect(bridgeProblem(near, [near, twice], systems)).toBe('twice');
  });

  it('存下来再读回；坏数据当作没有', () => {
    let saved = '';
    const value = { rows: [{ a: 1, b: 2, access: false }], show: 'access' as const, use: true };
    saveBridges(value, { setItem: (_, text) => void (saved = text) });
    expect(loadBridges({ getItem: () => saved })).toEqual(value);
    const empty = { rows: [], show: 'all', use: true };
    expect(loadBridges({ getItem: () => '{"show":false}' }).show).toBe('none');
    expect(loadBridges({ getItem: () => '{' })).toEqual(empty);
    expect(loadBridges({ getItem: () => '{"rows":[{"a":1,"b":1},null]}' })).toEqual(empty);
  });
});

describe('路线走跳桥', () => {
  const gates = buildGateGraph([
    [1, 3],
    [3, 4],
    [4, 2],
  ]);
  it('更短时走跳桥，并认得出哪一跳是跳桥', () => {
    const graph = withBridges(gates, [[2, 1]]);
    const [leg] = planLegs(systems, graph, {
      stops: [3, 2],
      kinds: ['gate'],
      avoid: NOTHING_TO_AVOID,
      mode: 'shortest',
    });
    expect(
      planLegs(systems, graph, {
        stops: [1, 2],
        kinds: ['gate'],
        avoid: NOTHING_TO_AVOID,
        mode: 'shortest',
      })[0]!.systems,
    ).toEqual([1, 2]);
    expect(leg!.systems).toHaveLength(3);
    expect(bridgesIn({ kind: 'gate', systems: [3, 1, 2] } as RouteLeg, gates)).toEqual([[1, 2]]);
    expect(bridgesIn({ kind: 'jump', systems: [1, 2] } as RouteLeg, gates)).toEqual([]);
    expect(gates.get(1)).toEqual([3]);
  });

  it('旗舰不能走，长须鲸和货舰可以', () => {
    const ship = (groupID: number, capitalSize: boolean) => ({
      groupID,
      limits: { capitalSize, noHighsec: false },
    });
    expect(canUseBridges(undefined)).toBe(true);
    expect(canUseBridges(ship(26, false))).toBe(true);
    expect(canUseBridges(ship(547, true))).toBe(false);
    for (const group of [513, 902, 883]) expect(canUseBridges(ship(group, true))).toBe(true);
  });
});
