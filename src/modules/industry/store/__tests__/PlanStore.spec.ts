import 'fake-indexeddb/auto';
import { beforeEach, describe, expect, it } from 'vitest';
import { createPinia, setActivePinia } from 'pinia';
import { db } from '@/core/db/db';
import { defaultPlanState } from '@/modules/industry/domain/plan/state';
import { usePlanStore } from '../PlanStore';

beforeEach(async () => {
  const map = new Map<string, string>();
  Object.defineProperty(globalThis, 'localStorage', {
    configurable: true,
    value: {
      getItem: (key: string) => map.get(key) ?? null,
      setItem: (key: string, value: string) => void map.set(key, value),
      removeItem: (key: string) => void map.delete(key),
      clear: () => map.clear(),
    },
  });
  setActivePinia(createPinia());
  await Promise.all([db.Plans.clear(), db.Profiles.clear()]);
});

const opened = async () => {
  const store = usePlanStore();
  await store.load();
  return store;
};
/** 相当于关掉页面再打开 */
const reopen = async () => {
  await usePlanStore().flush();
  setActivePinia(createPinia());
  return opened();
};

describe('多份计划', () => {
  it('以前那份搬成第一份，内容不变，只搬一次，原来那行留着', async () => {
    const old = { ...defaultPlanState(), targets: [{ typeID: 11999, quantity: 5 }], overrides: { 34: 'build' as const }, characterId: 'mine', characterChosen: true };
    old.library.manual = [{ blueprintTypeID: 1, me: 10, te: 20, original: true, runs: 1 }];
    await db.Plans.put({ id: 'current', data: old });
    let store = await opened();
    expect(store.plans).toHaveLength(1);
    expect(store.state).toEqual(old);
    store = await reopen();
    expect(store.plans).toHaveLength(1);
    expect(store.state).toEqual(old);
    expect((await db.Plans.get('current'))?.data).toEqual(old);
  });

  it('同时读取几次也只搬一份', async () => {
    await db.Plans.put({ id: 'current', data: { ...defaultPlanState(), targets: [{ typeID: 1, quantity: 1 }] } });
    const store = usePlanStore();
    await Promise.all([store.load(), store.load()]);
    expect(store.plans).toHaveLength(1);
  });

  it('再次进页面重新读取时，读取期间的改动不会被盖掉', async () => {
    const store = await opened();
    store.addTarget(1, 2);
    const reading = store.load();
    store.setSelfSource(44, { unitCost: 0, perHour: 3, market: true, via: 'pi' });
    await reading;
    expect(store.state.selfSources[44]).toMatchObject({ perHour: 3, via: 'pi' });
    expect((await reopen()).state.selfSources[44]).toMatchObject({ perHour: 3 });
  });

  it('各存各的，关掉再开还是上次打开的那份；蓝图库和技能来源共用', async () => {
    let store = await opened();
    const first = store.activeId;
    store.addTarget(1, 2);
    await store.createPlan();
    expect(store.state.targets).toEqual([]);
    store.addTarget(3, 4);
    store.upsertBlueprints([{ blueprintTypeID: 9, me: 5, te: 4, original: true, runs: 1 }]);
    store.chooseCharacter('mine');
    await store.renamePlan('  二号 ');
    const second = store.activeId;

    store = await reopen();
    expect(store.activeId).toBe(second);
    expect(store.active?.name).toBe('二号');
    expect(store.state.targets).toEqual([{ typeID: 3, quantity: 4 }]);
    await store.openPlan(first);
    expect(store.state.targets).toEqual([{ typeID: 1, quantity: 2 }]);
    expect(store.state.library.manual).toHaveLength(1);
    expect(store.state.characterId).toBe('mine');
  });

  it('只是打开看看不改更新时间', async () => {
    const store = await opened();
    const first = store.activeId;
    await store.createPlan();
    const before = store.plans.map((entry) => entry.updatedAt);
    await store.openPlan(first);
    await store.flush();
    expect(store.plans.map((entry) => entry.updatedAt)).toEqual(before);
  });

  it('复制的一份互不影响；删到最后一份会新建空的', async () => {
    const store = await opened();
    store.addTarget(1, 2);
    await store.duplicatePlan('副本');
    store.setTargetQuantity(1, 7);
    await store.deletePlan();
    expect(store.state.targets).toEqual([{ typeID: 1, quantity: 2 }]);
    await store.deletePlan();
    expect(store.plans).toHaveLength(1);
    expect(store.state.targets).toEqual([]);
    expect((await reopen()).plans).toHaveLength(1);
  });

  it('导出再导入：加成新的计划，带上设施档案，不覆盖本机的蓝图', async () => {
    const store = await opened();
    store.addTarget(1, 2);
    store.upsertBlueprints([{ blueprintTypeID: 9, me: 5, te: 4, original: true, runs: 1 }]);
    await store.createPlan();
    const text = await store.exportPlans(true);
    store.upsertBlueprints([{ blueprintTypeID: 9, me: 10, te: 20, original: true, runs: 1 }]);
    expect(await store.importPlans(text)).toBe(2);
    expect(store.plans).toHaveLength(4);
    expect(store.state.targets).toEqual([{ typeID: 1, quantity: 2 }]);
    expect(store.state.library.manual[0]?.me).toBe(10);
  });

  it('自定义售价跟着这份计划走，去掉成品就一起去掉', async () => {
    let store = await opened();
    store.addTarget(587, 1);
    store.addTarget(588, 1);
    store.setSalePrice(587, 5e6);
    store.setSalePrice(588, 0);
    expect(store.state.salePrices).toEqual({ 587: 5e6 });
    store = await reopen();
    expect(store.state.salePrices).toEqual({ 587: 5e6 });
    store.setSalePrice(588, 7e6);
    store.removeTarget(587);
    expect(store.state.salePrices).toEqual({ 588: 7e6 });
    store.setSalePrice(588);
    expect(store.state.salePrices).toEqual({});
  });

  it('以前复制的单份 JSON 能导入；不是计划就报错，什么都不变', async () => {
    const store = await opened();
    await store.importPlans(JSON.stringify({ ...defaultPlanState(), targets: [{ typeID: 5, quantity: 6 }] }));
    expect(store.state.targets).toEqual([{ typeID: 5, quantity: 6 }]);
    for (const bad of ['', '{}', '[]', '{"format":"other","plans":[]}']) await expect(store.importPlans(bad)).rejects.toThrow();
    expect(store.plans).toHaveLength(2);
  });
});
