import { describe, expect, it } from 'vitest';
import { compareDecryptorOptions } from '../chain';
import { defaultPlanState, parseInventionPrefs, parsePlanState } from '../state';
import { T, fakeBook, fakeEnv, fakePrices } from './world';

const prices = fakePrices();

describe('compareDecryptorOptions', () => {
  const source = fakeBook().get(T.frigate)!.invention!;
  const decryptor = { typeID: T.decryptor, name: 'D', probabilityMultiplier: 1.9, meModifier: 1, teModifier: -2, runsModifier: 2 };

  it('第一行是「不用」，期望成本 = 单次成本 ÷ 成功率，最低的每流程成本标 best', () => {
    const rows = compareDecryptorOptions(fakeEnv(), source, { t1: 'copy' }, [{ decryptor, price: 10 }], (id) => prices.get(id));
    expect(rows).toHaveLength(2);
    expect(rows[0]!.decryptor).toBeUndefined();
    expect(rows.filter((row) => row.best)).toHaveLength(1);
    const none = rows[0]!;
    expect(none.expectedPerBpc).toBeGreaterThan(20_000 * 2 + 30_000);
    expect(none.expectedPerRun).toBeCloseTo(none.expectedPerBpc! / none.runs, 9);
    // 成功率 ×1.9、流程 +2：便宜的解码器明显更省
    expect(rows[1]!.probability).toBeGreaterThan(none.probability);
    expect(rows[1]!.runs).toBe(none.runs + 2);
    expect(rows[1]!.best).toBe(true);
  });

  it('解码器没有价格时那一行成本为空，不会被标成最低', () => {
    const rows = compareDecryptorOptions(fakeEnv(), source, { t1: 'copy' }, [{ decryptor, price: undefined }], (id) => prices.get(id));
    expect(rows[1]!.expectedPerBpc).toBeUndefined();
    expect(rows[1]!.best).toBe(false);
    expect(rows[0]!.best).toBe(true);
  });
});

describe('计划状态：发明偏好与目标', () => {
  it('损坏的字段退回默认', () => {
    expect(parseInventionPrefs({ t2: 'x', t1: 7, decryptor: -1, t2Price: -5, t1Price: 12 })).toEqual({
      t2: 'auto',
      t1: 'auto',
      decryptor: 'none',
      t2Price: undefined,
      t1Price: 12,
    });
    const state = parsePlanState({ objective: 'nope', jobHourValue: -3, inventions: { '300': { t2: 'buy', decryptor: 'auto' }, abc: {} } });
    expect(state.objective).toBe('minCost');
    expect(state.jobHourValue).toBe(0);
    expect(Object.keys(state.inventions)).toEqual(['300']);
    expect(state.inventions[300]).toMatchObject({ t2: 'buy', decryptor: 'auto' });
    expect(parsePlanState(JSON.parse(JSON.stringify(defaultPlanState())))).toEqual(defaultPlanState());
  });

  it('旧计划的“最高利润”换成最低成本，任务小时价值留着；以前不看价值的目标不会突然用上', () => {
    expect(parsePlanState({ objective: 'maxProfit', slotHourValue: 500 })).toMatchObject({ objective: 'minCost', jobHourValue: 500 });
    expect(parsePlanState({ objective: 'maxIskPerHour', slotHourValue: 500 })).toMatchObject({ objective: 'maxIskPerHour', jobHourValue: 500 });
    expect(parsePlanState({ objective: 'minCost', slotHourValue: 500 })).toMatchObject({ objective: 'minCost', jobHourValue: 0 });
    expect(parsePlanState({ objective: 'minCost', jobHourValue: 500 }).jobHourValue).toBe(500);
  });
});
