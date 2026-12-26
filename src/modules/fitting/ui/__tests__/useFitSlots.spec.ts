// @vitest-environment jsdom
import { flushPromises } from '@vue/test-utils';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { computed, reactive, ref } from 'vue';
import type { Fit } from '@eveshipfit/dogma-engine';
import type { FittingIndexRow } from '@/core/sde';
import { useFitSlots, type FitSlotsDeps } from '../useFitSlots';

const sde = vi.hoisted(() => ({
  marketGroups: vi.fn<() => Promise<Map<number, unknown>>>(),
}));
vi.mock('@/core/sde', async (original) => ({
  ...(await original<typeof import('@/core/sde')>()),
  loadAbyssalBases: async () => new Map(),
  getMarketGroupMap: () => sde.marketGroups(),
  getType: async () => undefined,
  getTypeDogma: async () => ({ dogmaAttributes: [], dogmaEffects: [] }),
}));

const groups = new Map([
  [1, { parentGroupID: 100, name: { en: 'Disruptors' } }],
  [2, { parentGroupID: 100, name: { en: 'Scramblers' } }],
]);

const module_ = (id: number, market: number): FittingIndexRow => [
  id,
  7,
  52,
  1,
  market,
  2,
  0,
  0,
  0,
  0,
  0,
  0,
  id,
];

const setup = (chargeTypes: number[] = []) => {
  const rows = [module_(10, 1), module_(11, 1), module_(20, 2), module_(30, 1), module_(40, 2)];
  const fit = ref({
    ship: { type_id: 587 },
    items: [
      { slot: { type: 'medium', index: 0 }, type_id: 10, state: 'active', quantity: 1 },
      { slot: { type: 'medium', index: 1 }, type_id: 30, state: 'online', quantity: 1 },
    ],
  } as unknown as Fit);
  const menu = reactive({ show: false, x: 0, y: 0, kind: 'high', index: 0 });
  const variants = ref<unknown[]>([]);
  const similar = ref<{ typeID: number; group: string }[]>([]);
  const openSkills = vi.fn();
  const deps = {
    selected: ref([]),
    fit,
    menu,
    variants,
    similar,
    indexByType: ref(new Map(rows.map((row) => [row[0], row]))),
    lang: computed(() => 'en'),
    mode: ref('desktop'),
    i18n: { t: (key: string) => key },
    caps: ref({ activatable: new Set([10, 30]), heatable: new Set<number>() }),
    stateLabels: computed(() => ({
      online: 'Online',
      active: 'Active',
      overload: 'Overload',
      offline: 'Offline',
    })),
    browserShip: computed(() => ({ typeID: 587, groupID: 25 })),
    typeName: (id: number) => `type ${id}`,
    mutationOptions: () => [],
    openSkills,
    counts: computed(() => ({ high: 0, medium: 4, low: 0, rig: 0, subsystem: 0, service: 0 })),
    violationsOf: async () => [],
    chargeModules: ref(chargeTypes.map((typeID) => ({ typeID, groups: [83], moduleName: '' }))),
  } as unknown as FitSlotsDeps;
  return { api: useFitSlots(deps), menu, similar, openSkills };
};

const click = { clientX: 1, clientY: 1 } as MouseEvent;
const keys = (options: { key?: string | number }[]) => options.map((option) => option.key);

beforeEach(() => {
  sde.marketGroups.mockReset();
  sde.marketGroups.mockResolvedValue(groups);
});

describe('右键菜单', () => {
  it('先弹出再异步填变种和相似，相似里没有自己所在的市场分组', async () => {
    const { api, menu, similar } = setup();
    const done = api.onMenuSlot('medium', 0, click);
    expect(menu.show).toBe(true);
    expect(keys(api.menuOptions.value)).toContain('similar');
    await done;
    expect(similar.value.map((entry) => entry.typeID)).toEqual([20, 40]);
  });

  it('有空槽能装时列出填满空槽', async () => {
    const { api } = setup();
    await api.onMenuSlot('medium', 0, click);
    await flushPromises();
    expect(keys(api.menuOptions.value)).toContain('fill');
  });

  it('状态收进子菜单', () => {
    const { api } = setup();
    void api.onMenuSlot('medium', 0, click);
    const state = api.menuOptions.value[0]!;
    expect(state.key).toBe('state');
    expect(keys(state.children as { key: string }[])).toEqual([
      'state:online',
      'state:active',
      'state:offline',
    ]);
  });

  it('影响技能打开点中的那件装备', async () => {
    const { api, openSkills } = setup();
    await api.onMenuSlot('medium', 1, click);
    expect(keys(api.menuOptions.value)).toContain('skills');
    await api.onMenuSelect('skills');
    expect(openSkills).toHaveBeenCalledWith({ kind: 'medium', index: 1 });
  });

  it('过期的结果不覆盖后一次右键', async () => {
    const { api, similar } = setup();
    let release!: (value: Map<number, unknown>) => void;
    sde.marketGroups.mockReturnValueOnce(new Promise((resolve) => (release = resolve)));
    const first = api.onMenuSlot('medium', 0, click);
    await api.onMenuSlot('medium', 1, click);
    const second = similar.value.map((entry) => entry.typeID);
    release(new Map());
    await first;
    await flushPromises();
    expect(similar.value.map((entry) => entry.typeID)).toEqual(second);
  });

  it('有一个选中装备不能装弹药就不显示弹药', () => {
    const { api } = setup([10]);
    void api.onMenuSlot('medium', 1, click);
    expect(keys(api.menuOptions.value)).not.toContain('charges');
  });
});
