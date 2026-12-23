import { beforeEach, describe, expect, it, vi } from 'vitest';

vi.hoisted(() => {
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
});
vi.mock('@/core/db/db', () => {
  const table = { get: async () => undefined, put: async () => undefined, toArray: async () => [], bulkPut: async () => undefined };
  return { db: new Proxy({}, { get: () => table }) };
});

import { createPinia, setActivePinia } from 'pinia';
import { nextTick } from 'vue';
import { MANUAL_SOURCE_ID } from '@/shared/skillLevels';
import { blueprintSetup } from '@/modules/industry/domain/blueprints/setup';
import { reactionSetup } from '@/modules/industry/domain/jobs/reaction/setup';
import { ACCOUNTING_SKILL_TYPE_ID } from '@/modules/industry/domain/plan/profit';
import { industrySetup } from '@/modules/industry/domain/setup';
import { usePlanStore } from '../PlanStore';
import { usePriceStore } from '../PriceStore';
import { DEFAULT_CHARACTER_ID, useSkillChoiceStore } from '../SkillChoiceStore';
import { useTradeFees } from '../useTradeFees';

const blank = { profileId: MANUAL_SOURCE_ID, profileChosen: false };

beforeEach(() => {
  for (const setup of [industrySetup(), blueprintSetup(), reactionSetup()]) Object.assign(setup, blank, { manualLevels: {} });
  setActivePinia(createPinia());
});

describe('组件来源', () => {
  it('买是默认不用记；一次选好后能撤销，单独改过就不能再撤', () => {
    const store = usePlanStore();
    store.setMethod(1, 'build');
    store.buildOnly([2, 3]);
    expect(store.state.overrides).toEqual({ 2: 'build', 3: 'build' });
    store.undoMethods();
    expect(store.state.overrides).toEqual({ 1: 'build' });
    store.setMethod(1, 'buy');
    expect(store.state.overrides).toEqual({});
    store.buildOnly([2]);
    store.setMethod(4, 'build');
    expect(store.previous).toBeUndefined();
  });
});

describe('技能来源共用', () => {
  it('一处改了，其余几处和计划都跟着改', async () => {
    industrySetup().manualLevels = { 3380: 4 };
    reactionSetup().manualLevels = { 3380: 2, 45746: 3 };
    useSkillChoiceStore();
    // 以前分开存的合在一起，同一技能以制造的为准
    expect(reactionSetup().manualLevels).toEqual({ 3380: 4, 45746: 3 });

    const plan = usePlanStore();
    await plan.load();
    await nextTick();
    Object.assign(reactionSetup(), { profileId: 'char-1', profileChosen: true });
    await nextTick();
    await nextTick();
    expect(industrySetup().profileId).toBe('char-1');
    expect(blueprintSetup().profileId).toBe('char-1');
    expect(plan.state.characterId).toBe('char-1');

    plan.chooseCharacter('char-2');
    await nextTick();
    expect(industrySetup().profileId).toBe('char-2');

    Object.assign(industrySetup(), { profileId: MANUAL_SOURCE_ID, profileChosen: true });
    await nextTick();
    await nextTick();
    expect(plan.state.characterId).toBe(DEFAULT_CHARACTER_ID);
    expect(industrySetup().profileId).toBe(MANUAL_SOURCE_ID);
  });
});

describe('销售税和中介费', () => {
  it('不填按技能算；挂买单价出货不收中介费', () => {
    usePriceStore();
    const fees = useTradeFees((skillID) => (skillID === ACCOUNTING_SKILL_TYPE_ID ? 5 : 0));
    expect(fees.rates.value).toEqual(fees.bySkill.value);
    expect(fees.salesTaxPercent.value).toBeCloseTo(fees.bySkill.value.salesTax * 100, 3);
    expect(fees.brokerPercent.value > 0).toBe(fees.brokerApplies.value);
  });
});
