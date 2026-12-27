// @vitest-environment jsdom
import { beforeEach, describe, expect, it } from 'vitest';
import { nextTick, ref } from 'vue';
import { RING_MODEL_KEY, useRingModel } from '../useRingModel';

describe('圆环中心的 3D 舰船开关', () => {
  beforeEach(() => localStorage.clear());

  it('默认关，记住选择', async () => {
    const on = useRingModel(() => true);
    expect(on.value).toBe(false);
    on.value = true;
    await nextTick();
    expect(localStorage.getItem(RING_MODEL_KEY)).toBe('on');
    expect(useRingModel(() => true).value).toBe(true);
  });

  it('不能用时一直是关的；后端探测完能用了就照记住的来', () => {
    localStorage.setItem(RING_MODEL_KEY, 'on');
    const available = ref(false);
    const on = useRingModel(() => available.value);
    expect(on.value).toBe(false);
    available.value = true;
    expect(on.value).toBe(true);
  });
});
