// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { nextTick } from 'vue';
import { RING_MODEL_KEY, useRingModel } from '../useRingModel';

const pointer = (coarse: boolean) =>
  vi.stubGlobal('matchMedia', () => ({ matches: coarse }) as MediaQueryList);

describe('圆环中心的 3D 舰船开关', () => {
  beforeEach(() => localStorage.clear());
  afterEach(() => vi.unstubAllGlobals());

  it('鼠标设备默认开，触屏默认关', () => {
    pointer(false);
    expect(useRingModel(true).value).toBe(true);
    pointer(true);
    expect(useRingModel(true).value).toBe(false);
  });

  it('记住选择', async () => {
    pointer(true);
    const on = useRingModel(true);
    on.value = true;
    await nextTick();
    expect(localStorage.getItem(RING_MODEL_KEY)).toBe('on');
    expect(useRingModel(true).value).toBe(true);
  });

  it('正式构建里没有 3D 舰船，一直是关的', () => {
    pointer(false);
    localStorage.setItem(RING_MODEL_KEY, 'on');
    expect(useRingModel(false).value).toBe(false);
  });
});
