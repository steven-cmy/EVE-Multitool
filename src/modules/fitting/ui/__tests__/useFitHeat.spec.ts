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

const setup = (states: Record<number, string> = {}) => {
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
  const heat = useFitHeat({
    fit,
    stats: ref({}),
    selected: ref([{ kind: 'medium', index: 0 }]),
    flash: vi.fn(),
    i18n: { t: (key: string) => key },
    counts: computed(() => ({ high: 2, medium: 3, low: 0, rig: 3, subsystem: 0, service: 0 })),
    caps: ref({ activatable: new Set([1, 2, 4]), heatable: new Set([1, 2, 4]) }),
    calculateFit,
    updateFit,
  } as unknown as FitHeatDeps);
  return { fit, heat, calculateFit, updateFit };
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
    heat.setHeatChoice('medium-1', { overheat: false });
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
      fit.value.items.map((item) => [item.type_id, 'index' in item.slot && item.slot.index, item.state]),
    ).toEqual([
      [1, 0, 'active'],
      [2, 2, 'active'],
      [3, 1, 'online'],
      [4, 0, 'active'],
    ]);
    expect(heat.showHeat.value).toBe(false);
  });
});
