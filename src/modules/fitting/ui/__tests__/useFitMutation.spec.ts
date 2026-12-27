// @vitest-environment jsdom
import { flushPromises } from '@vue/test-utils';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { computed, effectScope, ref, type EffectScope } from 'vue';
import type { Fit, FitItem } from '@eveshipfit/dogma-engine';
import { droneKey } from '../../domain/model';
import { parseEft } from '../../domain/eft';

const NAMES: Record<string, number> = { Web: 100, Hammer: 300, Unstable: 900, Exigent: 901 };
const PLASMIDS = new Map([
  [200, [{ id: 900, bases: [100], ranges: { 50: [0.8, 1.5], 54: [0.9, 1.2] } }]],
  [400, [{ id: 901, bases: [300], ranges: { 64: [0.9, 1.2] } }]],
]);
const DOGMA: Record<number, [number, number][]> = {
  100: [
    [50, 40],
    [54, 10000],
  ],
  300: [[64, 2]],
};

vi.mock('@/core/sde', async (original) => ({
  ...(await original<typeof import('@/core/sde')>()),
  loadMutaplasmids: async () => PLASMIDS,
  findTypeByExactName: async (name: string) => NAMES[name],
  getDogmaUnits: async () => new Map(),
  getDogmaAttributes: async () =>
    new Map(
      [
        [50, 'cpu'],
        [54, 'maxRange'],
        [64, 'damageMultiplier'],
      ].map(([attributeID, name]) => [attributeID, { attributeID, name }]),
    ),
  getTypeDogma: async (id: number) => ({
    dogmaAttributes: (DOGMA[id] ?? []).map(([attributeID, value]) => ({ attributeID, value })),
    dogmaEffects: [{ effectID: 13, isDefault: true }],
  }),
}));
const fetchDynamicItem = vi.hoisted(() => vi.fn());
vi.mock('@/core/esi/dynamicItem', () => ({ fetchDynamicItem }));

const { useFitMutation } = await import('../useFitMutation');
const { attachEftMutations } = await import('../resolveMutation');

let scope: EffectScope;

const setup = async (items: unknown[], free = 3) => {
  const fit = ref({ ship: { type_id: 587 }, items } as Fit);
  const conditions = { activeDrones: ref<Record<string, number>>({}) };
  const history = { record: vi.fn() };
  const labels: string[] = [];
  const deps = {
    fit,
    conditions,
    history,
    flash: vi.fn(),
    i18n: { t: (key: string) => key },
    lang: computed(() => 'en'),
    uiLang: computed(() => 'en'),
    hasShip: computed(() => fit.value.ship.type_id > 0),
    selected: ref([]),
    primarySelected: ref<{ kind: string; index: number }>(),
    bayPopup: ref(),
    activeTabId: ref('a'),
    indexByType: ref(
      new Map([
        [100, [100, 7, 65]],
        [300, [300, 18, 100]],
      ]),
    ),
    typeName: (id: number) => `type ${id}`,
    englishName: (id: number) => `type ${id}`,
    violationText: (violation: { rule: { type: string } }) => violation.rule.type,
    counts: ref({ medium: free }),
    rackTitles: ref({ medium: 'mid' }),
    updateFit: (mutate: (current: Fit) => Fit, label: string) => {
      labels.push(label);
      fit.value = mutate(fit.value);
    },
    closeBay: vi.fn(),
    persist: vi.fn(),
    slotKindOf: async () => 'medium',
    validateCandidate: vi.fn(async (): Promise<unknown> => undefined),
  };
  const api = scope.run(() => useFitMutation(deps as never))!;
  await api.loadMutationData();
  return { api, deps, fit, conditions, history, labels };
};

const web = { type_id: 100, slot: { type: 'medium', index: 0 }, state: 'overload' };
const hammers = { type_id: 300, slot: { type: 'drone_bay' }, state: 'active', quantity: 5 };

beforeEach(() => {
  scope = effectScope();
  fetchDynamicItem.mockReset();
});
afterEach(() => {
  scope.stop();
  vi.useRealTimers();
});

describe('属性编辑', () => {
  it('普通装备选质体后变成深渊装备并打开编辑，数值从基础值开始', async () => {
    const { api, fit } = await setup([web]);
    expect(api.mutationOptions([0])[0]!.children).toHaveLength(1);
    await api.onMutationSelect([0], 'mutation:apply:900');
    expect(fit.value.items[0]).toMatchObject({
      type_id: 200,
      state: 'overload',
      mutation: { base: 100, mutaplasmid: 900, attributes: { 50: 40, 54: 10000 } },
    });
    expect(api.editorRows.value.map((row) => [row.label, row.low, row.high])).toEqual([
      ['cpu', 32, 60],
      ['maxRange', 9000, 12000],
    ]);
  });

  it('改数值会截到范围内并写回装配，停手后只记一条历史', async () => {
    const { api, fit, history } = await setup([web]);
    await api.onMutationSelect([0], 'mutation:apply:900');
    vi.useFakeTimers();
    api.setRoll(50, 35);
    api.setRoll(54, 99999);
    vi.advanceTimersByTime(200);
    expect(fit.value.items[0]!.mutation!.attributes).toEqual({ 50: 35, 54: 12000 });
    expect(history.record).not.toHaveBeenCalled();
    vi.advanceTimersByTime(1000);
    expect(history.record).toHaveBeenCalledTimes(1);
    api.undoRolls();
    expect(fit.value.items[0]!.mutation!.attributes).toEqual({ 50: 40, 54: 10000 });
  });

  it('还没写回就关闭窗口，改动不丢', async () => {
    const { api, fit, history } = await setup([web]);
    await api.onMutationSelect([0], 'mutation:apply:900');
    api.setRoll(50, 35);
    api.closeEditor();
    expect(fit.value.items[0]!.mutation!.attributes).toMatchObject({ 50: 35 });
    expect(history.record).toHaveBeenCalledTimes(1);
    expect(api.editor.value).toBeUndefined();
  });

  it('装备被撤销或卸下时关闭窗口', async () => {
    const { api, fit } = await setup([web]);
    await api.onMutationSelect([0], 'mutation:apply:900');
    fit.value = { ...fit.value, items: [web as unknown as FitItem] };
    await flushPromises();
    expect(api.editor.value).toBeUndefined();
  });

  it('还原成原版装备', async () => {
    const { api, fit } = await setup([web]);
    await api.onMutationSelect([0], 'mutation:apply:900');
    await api.onMutationSelect([0], 'mutation:revert');
    expect(fit.value.items[0]).toEqual(web);
  });

  it('无人机整组转换，放出数量跟着新的数值走', async () => {
    const { api, fit, conditions } = await setup([hammers]);
    conditions.activeDrones.value = { 300: 5 };
    await api.onMutationSelect(api.droneTargets('300'), 'mutation:apply:901');
    api.setRoll(64, 2.2);
    api.closeEditor();
    const item = fit.value.items[0]!;
    expect(item).toMatchObject({ type_id: 400, quantity: 5, mutation: { attributes: { 64: 2.2 } } });
    expect(conditions.activeDrones.value[droneKey(item)]).toBe(5);
  });
});

describe('导入单件', () => {
  const text = {
    kind: 'text' as const,
    baseName: 'Web',
    mutaplasmidName: 'Unstable',
    attributes: [{ name: 'cpu', value: 35 }],
  };

  it('文本装进第一个空槽，不替换已装的', async () => {
    const { api, deps, fit } = await setup([web]);
    deps.primarySelected.value = { kind: 'medium', index: 0 };
    await api.importSingle(text);
    expect(fit.value.items).toHaveLength(2);
    expect(fit.value.items[1]).toMatchObject({
      type_id: 200,
      slot: { type: 'medium', index: 1 },
      state: 'active',
      mutation: { base: 100, mutaplasmid: 900, attributes: { 50: 35, 54: 10000 } },
    });
  });

  it('选中的是空槽就装在那里', async () => {
    const { api, deps, fit } = await setup([]);
    deps.primarySelected.value = { kind: 'medium', index: 2 };
    await api.importSingle(text);
    expect(fit.value.items[0]!.slot).toEqual({ type: 'medium', index: 2 });
  });

  it('游戏链接按接口给的数值原样导入；相同的无人机加一架', async () => {
    fetchDynamicItem.mockResolvedValue({
      base: 300,
      mutaplasmid: 901,
      attributes: new Map([
        [64, 2.123456789],
        [9, 480],
      ]),
    });
    const { api, fit } = await setup([hammers]);
    const link = { kind: 'link' as const, typeID: 400, itemID: 1 };
    await api.importSingle(link);
    await api.importSingle(link);
    expect(fit.value.items).toHaveLength(2);
    expect(fit.value.items[1]).toMatchObject({
      type_id: 400,
      quantity: 2,
      mutation: { attributes: { 64: 2.123456789 } },
    });
  });

  it('没有舰船、没有空位、质体不匹配、不能装时说明原因，装配不变', async () => {
    const { api, deps, fit } = await setup([web], 1);
    await expect(api.importSingle(text)).rejects.toThrow('fitting.window.noFreeSlot');
    deps.counts.value.medium = 3;
    await expect(api.importSingle({ ...text, mutaplasmidName: 'Exigent' })).rejects.toThrow(
      'fitting.mutation.mismatch',
    );
    deps.validateCandidate.mockResolvedValueOnce({ rule: { type: 'ship_restricted' } });
    await expect(api.importSingle(text)).rejects.toThrow('ship_restricted');
    expect(fit.value.items).toEqual([web]);
    fit.value = { ...fit.value, ship: { type_id: 0 } };
    await expect(api.importSingle(text)).rejects.toThrow('fitting.window.emptyShipTitle');
  });
});

describe('EFT 导入后补回突变', () => {
  const eft = (plasmid: string) =>
    parseEft(`[Vexor, a]

Web [1]

Hammer x5 [2]

[1] Web
  Unstable
  cpu 35, maxRange 10000

[2] Hammer
  ${plasmid}
  damageMultiplier 2.2
`);
  const imported = {
    ship: { type_id: 626 },
    items: [
      { ...web, type_id: 200, mutation: { base: 100, attributes: { 50: 35, 54: 10000 } } },
      { ...hammers, quantity: 7 },
    ],
  } as unknown as Fit;

  it('装备记上质体，无人机从原版那组里分出来', async () => {
    const { fit, unresolved } = await attachEftMutations(imported, eft('Exigent'));
    expect(unresolved).toBe(0);
    expect(fit.items[0]!.mutation).toMatchObject({ mutaplasmid: 900 });
    expect(fit.items.slice(1)).toMatchObject([
      { type_id: 300, quantity: 2 },
      { type_id: 400, quantity: 5, mutation: { base: 300, attributes: { 64: 2.2 } } },
    ]);
  });

  it('认不出质体的无人机仍按原版，并计数', async () => {
    const { fit, unresolved } = await attachEftMutations(imported, eft('Nope'));
    expect(unresolved).toBe(1);
    expect(fit.items[1]).toMatchObject({ type_id: 300, quantity: 7 });
  });
});
