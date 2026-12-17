import { describe, expect, it } from 'vitest';
import type { BattleUnit } from '../analysis';
import {
  applyBattleEdits,
  editsFromQuery,
  editsToQuery,
  emptyEdits,
  type BattleEdits,
} from '../battleEdits';
import { at, crew, kill } from './helpers';

const engagementUnit = (minute: number, victimBase: number): BattleUnit => {
  const kills = [0, 1].map((i) => kill(minute + i, { a: 1, ch: victimBase + i }, crew(9, 900, 3)));
  return {
    id: kills[0]!.killmailID,
    level: 'engagement',
    systems: [30_000_001],
    startedAt: at(minute),
    endedAt: at(minute + 1),
    kills,
  };
};

const battleOf = (children: BattleUnit[]): BattleUnit => ({
  id: children[0]!.id,
  level: 'battle',
  systems: [30_000_001],
  startedAt: children[0]!.startedAt,
  endedAt: children[children.length - 1]!.endedAt,
  kills: children.flatMap((child) => child.kills),
  children,
});

const make = () => {
  const e1 = engagementUnit(0, 100);
  const e2 = engagementUnit(20, 200);
  const e3 = engagementUnit(60, 300);
  const e4 = engagementUnit(120, 400);
  return { b1: battleOf([e1, e2]), b2: battleOf([e3]), b3: battleOf([e4]), e1, e2 };
};

describe('applyBattleEdits', () => {
  it('没有调整时原样返回', () => {
    const { b1, b2 } = make();
    const list = [b1, b2];
    expect(applyBattleEdits(list, emptyEdits())).toBe(list);
  });

  it('合并：击杀合在一起、记录被合并的 ID、加手动连接、结果按开始时间排序', () => {
    const { b1, b2, b3 } = make();
    const merged = applyBattleEdits([b1, b2, b3], {
      merges: [[b1.id, b3.id]],
      splits: [],
      adds: [],
    });
    expect(merged.map((unit) => unit.id)).toEqual([b1.id, b2.id]);
    const unit = merged[0]!;
    expect(unit.merged).toEqual([b1.id, b3.id]);
    expect(unit.kills).toHaveLength(b1.kills.length + b3.kills.length);
    expect(unit.children).toHaveLength(3);
    expect(unit.links?.some((link) => link.kind === 'manual')).toBe(true);
    const times = unit.kills.map((k) => Date.parse(k.time));
    expect([...times].sort((a, b) => a - b)).toEqual(times);
  });

  it('拆开：战斗换成它的遭遇，并记下原战斗', () => {
    const { b1, b2, e1, e2 } = make();
    const out = applyBattleEdits([b1, b2], { merges: [], splits: [b1.id], adds: [] });
    expect(out.map((unit) => unit.id)).toEqual([e1.id, e2.id, b2.id]);
    expect(out[0]!.level).toBe('battle');
    expect(out[0]!.splitFrom).toBe(b1.id);
  });

  it('不认识的 ID 忽略，只剩一场的合并组不处理', () => {
    const { b1, b2 } = make();
    const edits: BattleEdits = {
      merges: [
        [b1.id, 999],
        [999, 998],
      ],
      splits: [12345],
      adds: [],
    };
    expect(applyBattleEdits([b1, b2], edits).map((unit) => unit.id)).toEqual([b1.id, b2.id]);
  });

  it('先拆再合：拆出来的遭遇可以和别的战斗合并', () => {
    const { b1, b2, e1, e2 } = make();
    const out = applyBattleEdits([b1, b2], { merges: [[e2.id, b2.id]], splits: [b1.id], adds: [] });
    expect(out.map((unit) => unit.id)).toEqual([e1.id, e2.id]);
    expect(out[1]!.merged).toEqual([e2.id, b2.id]);
  });
});

describe('bm / bs 链接参数', () => {
  it('生成和解析互为逆操作', () => {
    const edits: BattleEdits = {
      merges: [
        [1, 2, 3],
        [4, 5],
      ],
      splits: [7, 8],
      adds: [],
    };
    const query = editsToQuery(edits);
    expect(query).toEqual({ bm: '1.2.3~4.5', bs: '7.8' });
    expect(editsFromQuery(query.bm, query.bs)).toEqual(edits);
  });

  it('没有调整时不写参数', () => {
    expect(editsToQuery(emptyEdits())).toEqual({});
  });

  it('坏参数当作没有：非数字、单个 ID 的合并组', () => {
    expect(editsFromQuery('a.b~5', 'x.-1.0')).toEqual({ merges: [], splits: [], adds: [] });
    expect(editsFromQuery(undefined, undefined)).toEqual(emptyEdits());
  });
});

describe('加入的战斗', () => {
  it('写进链接的 ba，读回来一致', () => {
    const edits = { merges: [[1, 9]], splits: [], adds: [9] };
    expect(editsToQuery(edits)).toEqual({ bm: '1.9', ba: '9' });
    expect(editsFromQuery('1.9', undefined, '9')).toEqual(edits);
    expect(editsFromQuery(undefined, undefined, 'x')).toEqual(emptyEdits());
  });
});
