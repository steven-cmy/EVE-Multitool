import { describe, expect, it } from 'vitest';
import { checkBlueprint, checkSkills, checkSlots, checkStock, combineStates } from '../readiness';

const bpo = { type_id: 1, quantity: -1, runs: -1, material_efficiency: 10, time_efficiency: 20 };
const bpc = (runs: number) => ({ type_id: 1, quantity: -2, runs, material_efficiency: 2, time_efficiency: 4 });

describe('combineStates', () => {
  it('缺少优先于没有数据，没有数据优先于满足', () => {
    expect(combineStates(['ok', 'unknown', 'missing'])).toBe('missing');
    expect(combineStates(['ok', 'unknown'])).toBe('unknown');
    expect(combineStates(['ok', 'idle'])).toBe('ok');
    expect(combineStates(['idle'])).toBe('idle');
    expect(combineStates([])).toBe('idle');
  });
});

describe('checkSkills', () => {
  it('等级够为满足，不够为缺少，不知道为没有数据', () => {
    const levels = new Map<number, number | undefined>([[10, 5], [11, 2], [12, undefined]]);
    const result = checkSkills(
      [{ typeID: 10, level: 5 }, { typeID: 11, level: 3 }, { typeID: 12, level: 1 }],
      (id) => levels.get(id),
    );
    expect(result.map((entry) => entry.state)).toEqual(['ok', 'missing', 'unknown']);
  });
  it('同一技能取最高要求', () => {
    expect(checkSkills([{ typeID: 10, level: 1 }, { typeID: 10, level: 4 }], () => 3)).toEqual([
      { typeID: 10, need: 4, have: 3, state: 'missing' },
    ]);
  });
});

describe('checkStock', () => {
  it('没有库存数据时不判断', () => {
    expect(checkStock(undefined, 34, 1)).toBe('unknown');
    expect(checkStock({}, 34, 1)).toBe('missing');
    expect(checkStock({ 34: 5 }, 34, 5)).toBe('ok');
  });
});

describe('checkBlueprint', () => {
  const ask = (need: 'original' | 'copy' | 'any', runs = 1) => ({ typeID: 1, need, runs });
  it('没读过角色蓝图时是没有数据，读过但没有才是缺少', () => {
    expect(checkBlueprint(ask('any'), undefined, []).state).toBe('unknown');
    expect(checkBlueprint(ask('any'), [], []).state).toBe('missing');
  });
  it('研究和复制只认原版，发明只认拷贝', () => {
    expect(checkBlueprint(ask('original'), [bpc(10)], []).state).toBe('missing');
    expect(checkBlueprint(ask('original'), [bpo], []).state).toBe('ok');
    expect(checkBlueprint(ask('copy'), [bpo], []).state).toBe('missing');
    expect(checkBlueprint(ask('copy'), [bpc(1)], []).state).toBe('ok');
  });
  it('拷贝流程数合计要够', () => {
    expect(checkBlueprint(ask('any', 15), [bpc(10), bpc(5)], []).state).toBe('ok');
    expect(checkBlueprint(ask('any', 16), [bpc(10), bpc(5)], []).state).toBe('missing');
  });
  it('手填的蓝图也算，且不和读到的重复相加', () => {
    const manual = [{ blueprintTypeID: 1, me: 2, te: 4, original: false, runs: 10 }];
    expect(checkBlueprint(ask('any', 10), undefined, manual).state).toBe('ok');
    expect(checkBlueprint(ask('any', 11), undefined, manual).state).toBe('unknown');
    expect(checkBlueprint(ask('any', 11), [bpc(10)], manual).state).toBe('missing');
  });
});

describe('checkSlots', () => {
  it('不知道总数或占用时不判断；总数就不够时直接算缺少', () => {
    expect(checkSlots(1, undefined, undefined).state).toBe('unknown');
    expect(checkSlots(1, 11, undefined).state).toBe('unknown');
    expect(checkSlots(12, 11, undefined).state).toBe('missing');
    expect(checkSlots(2, 11, 9).state).toBe('ok');
    expect(checkSlots(3, 11, 9).state).toBe('missing');
  });
});
