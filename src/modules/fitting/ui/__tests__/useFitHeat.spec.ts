import { flushPromises } from '@vue/test-utils';
import { describe, expect, it, vi } from 'vitest';
import { computed, nextTick, ref } from 'vue';
import type { Fit } from '@eveshipfit/dogma-engine';
import { useFitHeat, type FitHeatDeps } from '../useFitHeat';

/** 中槽：微曲 1、扰断 2、护盾扩展 3；高槽一门炮 4 */
const HEAT: Record<number, { damage: number; absorption: number; cycle: number; hp: number }> = {
  1: { damage: 7, absorption: 0.04, cycle: 10, hp: 40 },
  2: { damage: 4, absorption: 0.02, cycle: 5, hp: 40 },
  3: { damage: 0, absorption: 0, cycle: 0, hp: 40 },
  4: { damage: 1, absorption: 0.02, cycle: 3, hp: 40 },
};

const HEAT_STATS = {
  heat: { generation: 1, attenuation: { high: 0.5, medium: 0.5, low: 0.5 } },
  modules: {
    'medium-0': { heat: HEAT[1] },
    'medium-1': { heat: HEAT[2] },
    'medium-2': { heat: HEAT[3] },
    'high-0': { heat: HEAT[4] },
  },
};

const setup = (states: Record<number, string> = {}, initial: object = {}) => {
  const fit = ref({
    ship: { type_id: 587 },
    items: [
      { type_id: 1, slot: { type: 'medium', index: 0 }, state: states[1] ?? 'active' },
      { type_id: 2, slot: { type: 'medium', index: 1 }, state: states[2] ?? 'active' },
      { type_id: 3, slot: { type: 'medium', index: 2 }, state: states[3] ?? 'online' },
      { type_id: 4, slot: { type: 'high', index: 0 }, state: 'active', charge: { type_id: 9 } },
    ],
  } as unknown as Fit);
  const calculateFit = vi.fn(async (target: Fit) => ({
    stats: {
      heat: { generation: 1, attenuation: { high: 0.5, medium: 0.5, low: 0.5 } },
      modules: Object.fromEntries(
        target.items.map((item) => [
          `${item.slot.type}-${'index' in item.slot ? item.slot.index : 0}`,
          { heat: HEAT[item.type_id] },
        ]),
      ),
    },
  }));
  const updateFit = vi.fn((mutate: (current: Fit) => Fit) => {
    fit.value = mutate(fit.value);
  });
  const stats = ref(initial);
  const heat = useFitHeat({
    fit,
    stats,
    selected: ref([{ kind: 'medium', index: 0 }]),
    flash: vi.fn(),
    i18n: { t: (key: string) => key },
    counts: computed(() => ({ high: 2, medium: 3, low: 0, rig: 3, subsystem: 0, service: 0 })),
    caps: ref({ activatable: new Set([1, 2, 4]), heatable: new Set([1, 2, 4]) }),
    calculateFit,
    updateFit,
  } as unknown as FitHeatDeps);
  return { fit, stats, heat, calculateFit, updateFit };
};

const open = async (heat: ReturnType<typeof useFitHeat>) => {
  heat.showHeat.value = true;
  await nextTick();
  await flushPromises();
  return heat.heatRacks.value.find((rack) => rack.kind === 'medium')!;
};

describe('useFitHeat', () => {
  it('打开时按全部超载计算；没有标超载时默认算上所有能超载的装备', async () => {
    const { heat, calculateFit } = setup();
    const rack = await open(heat);
    expect(calculateFit.mock.calls[0]![0].items.every((item) => item.state === 'overload')).toBe(
      true,
    );
    expect(rack.rows.map((row) => [row.typeID, row.overheat, row.priority])).toEqual([
      [1, true, 'high'],
      [2, true, 'high'],
      [3, false, 'low'],
    ]);
    // 被动装备换到两件超载装备中间
    expect(rack.optimized.map((row) => row?.typeID)).toEqual([1, 3, 2]);
    expect(rack.rows[0]!.after).toBeGreaterThan(rack.rows[0]!.before);
  });

  it('装配里已经标了超载的，默认只算这些', async () => {
    const { heat } = setup({ 2: 'overload' });
    const rack = await open(heat);
    expect(rack.rows.map((row) => row.overheat)).toEqual([false, true, false]);
    expect(rack.rows.map((row) => row.priority)).toEqual(['normal', 'high', 'low']);
  });

  it('离线装备不能超载；改勾选后立即重排', async () => {
    const { heat } = setup({ 1: 'offline' });
    const rack = await open(heat);
    expect(rack.rows[0]!.canOverheat).toBe(false);
    heat.placeHeat('medium', 'medium-1');
    expect(heat.heatRacks.value.find((entry) => entry.kind === 'medium')!.moved).toBe(false);
  });

  it('没有能超载的装备的那一排不列出来', async () => {
    const { heat } = setup({ 1: 'offline', 2: 'offline' });
    await open(heat);
    expect(heat.heatRacks.value.map((rack) => rack.kind)).toEqual(['high']);
  });

  it('应用时只换位置，记一条历史', async () => {
    const { fit, heat, updateFit } = setup();
    await open(heat);
    heat.applyHeatOrder();
    expect(updateFit).toHaveBeenCalledTimes(1);
    expect(updateFit).toHaveBeenCalledWith(expect.any(Function), 'heat order');
    expect(
      fit.value.items.map((item) => [
        item.type_id,
        'index' in item.slot && item.slot.index,
        item.state,
      ]),
    ).toEqual([
      [1, 0, 'active'],
      [2, 2, 'active'],
      [3, 1, 'online'],
      [4, 0, 'active'],
    ]);
    expect(heat.showHeat.value).toBe(false);
  });
});

describe('超载装备比优化后早烧毁的百分比', () => {
  it('没有标超载时不显示；标了的显示差多少', () => {
    expect(setup({}, HEAT_STATS).heat.heatLoss.value).toEqual({});
    // 微曲和扰断相邻，优化后被动装备隔在中间，两件都能撑得更久
    const loss = setup({ 1: 'overload', 2: 'overload' }, HEAT_STATS).heat.heatLoss.value;
    expect(Object.keys(loss).sort()).toEqual(['medium-0', 'medium-1']);
    expect(loss['medium-0']!.text).toMatch(/^-\d+%$/);
  });

  it('百分比等于窗口里前后时间的差', async () => {
    const { heat } = setup({ 1: 'overload', 2: 'overload' }, HEAT_STATS);
    const [row] = (await open(heat)).rows;
    const percent = Math.round((1 - row!.before / row!.after) * 100);
    expect(heat.heatLoss.value['medium-0']!.text).toBe(`-${percent}%`);
  });

  it('只有一件超载时放在哪里都一样，不显示', () => {
    expect(setup({ 1: 'overload' }, HEAT_STATS).heat.heatLoss.value).toEqual({});
  });

  it('排过序应用后，再打开窗口沿用这个顺序；重置后同等对待', async () => {
    const { heat } = setup({ 1: 'overload', 2: 'overload' }, HEAT_STATS);
    expect((await open(heat)).sorted).toBe(false);
    heat.placeHeat('medium', 'medium-1', 0);
    heat.applyHeatOrder();
    await flushPromises();
    const rack = await open(heat);
    expect(rack.sorted).toBe(true);
    expect(rack.entries.map((entry) => entry.typeID)).toEqual([2, 1, 3]);
    heat.resetHeat('medium');
    expect(heat.heatRacks.value.find((entry) => entry.kind === 'medium')!.sorted).toBe(false);
  });

  it('放进不超载区的装备，应用后再打开仍在那里', async () => {
    const { heat } = setup({}, HEAT_STATS);
    await open(heat);
    heat.placeHeat('medium', 'medium-0');
    heat.applyHeatOrder();
    await flushPromises();
    const rack = await open(heat);
    expect(rack.entries.map((entry) => [entry.typeID, entry.overheat])).toEqual([
      [2, true],
      [1, false],
      [3, false],
    ]);
  });

  it('分组的武器合成一项，一起放进不超载区', async () => {
    const { fit, heat } = setup();
    fit.value = {
      ...fit.value,
      items: [0, 1].map((index) => ({
        type_id: 4,
        slot: { type: 'high', index },
        state: 'active',
        weaponGroup: 1,
      })),
    } as unknown as Fit;
    heat.showHeat.value = true;
    await nextTick();
    await flushPromises();
    const high = () => heat.heatRacks.value.find((entry) => entry.kind === 'high')!;
    expect(high().entries.map((entry) => [entry.typeID, entry.count, entry.from])).toEqual([
      [4, 2, [0, 1]],
    ]);
    heat.placeHeat('high', 'high-0');
    expect(high().rows.map((row) => row.overheat)).toEqual([false, false]);
  });
});
