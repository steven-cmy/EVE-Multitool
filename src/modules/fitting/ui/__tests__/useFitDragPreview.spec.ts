// @vitest-environment jsdom
import { flushPromises } from '@vue/test-utils';
import { describe, expect, it, vi } from 'vitest';
import { computed, ref } from 'vue';
import type { Fit } from '@eveshipfit/dogma-engine';
import type { FitStats } from '@/modules/fitting/domain/engine/esf';
import { endFitDrag, fitDrag, startFitDrag } from '../dragState';
import { useFitDragPreview } from '../useFitDragPreview';

vi.mock('@/core/sde', async (original) => ({
  ...(await original<typeof import('@/core/sde')>()),
  getTypeDogma: async () => ({ dogmaAttributes: [], dogmaEffects: [] }),
}));

const stats = (cpuUsed: number) =>
  ({
    cpuUsed,
    cpuOutput: 100,
    powerUsed: 0,
    powerOutput: 50,
    calibrationUsed: 0,
    calibration: 400,
  }) as FitStats;

const setup = () => {
  const fit = ref({
    ship: { type_id: 587 },
    items: [{ slot: { type: 'medium', index: 0 }, type_id: 10, state: 'online', quantity: 1 }],
  } as unknown as Fit);
  // 每个装备占 30 CPU
  const calculate = vi.fn<(candidate: Fit) => Promise<FitStats>>(async (candidate) =>
    stats(candidate.items.length * 30),
  );
  const preview = useFitDragPreview({
    fit,
    stats: ref(stats(30)),
    counts: computed(() => ({ high: 0, medium: 3, low: 0, rig: 0, subsystem: 0, service: 0 })),
    slotKindOf: async () => 'medium',
    calculate,
  });
  return { preview, calculate };
};

describe('拖拽预览', () => {
  it('环外拖入显示增加量，拖拽结束清空', async () => {
    const { preview } = setup();
    startFitDrag({ source: 'outside', typeID: 11, categoryID: 7 });
    await flushPromises();
    expect(preview.value?.cpu).toEqual({ delta: 30, total: 100 });
    window.dispatchEvent(new Event('dragend'));
    expect(fitDrag.value).toBeUndefined();
    await flushPromises();
    expect(preview.value).toBeUndefined();
  });

  it('环内拖出显示减少量', async () => {
    const { preview } = setup();
    startFitDrag({ source: 'ring', typeID: 10, fromKind: 'medium', fromIndex: 0 });
    await flushPromises();
    expect(preview.value?.cpu.delta).toBe(-30);
    endFitDrag();
  });

  it('弹药不预览', async () => {
    const { preview, calculate } = setup();
    startFitDrag({ source: 'outside', typeID: 12, categoryID: 8 });
    await flushPromises();
    expect(preview.value).toBeUndefined();
    expect(calculate).not.toHaveBeenCalled();
    endFitDrag();
  });
});
