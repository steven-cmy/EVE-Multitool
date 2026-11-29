import { describe, expect, it } from 'vitest';
import type { Fit } from '@eveshipfit/dogma-engine';
import { itemAt, setModule, swapSlots } from '../model';

const base = (): Fit => ({
  ship: { type_id: 587 },
  items: [
    { type_id: 1, slot: { type: 'high', index: 0 }, state: 'online' },
    { type_id: 2, slot: { type: 'high', index: 1 }, state: 'active' },
  ],
});

describe('swapSlots', () => {
  it('两个槽位都有装备时交换，状态保留', () => {
    const next = swapSlots(base(), 'high', 0, 'high', 1);
    expect(itemAt(next, 'high', 0)?.type_id).toBe(2);
    expect(itemAt(next, 'high', 0)?.state).toBe('active');
    expect(itemAt(next, 'high', 1)?.type_id).toBe(1);
    expect(itemAt(next, 'high', 1)?.state).toBe('online');
  });

  it('目标为空时等于移动', () => {
    const fit = setModule(base(), 'high', 2, 3);
    const next = swapSlots(fit, 'high', 0, 'high', 2);
    expect(itemAt(next, 'high', 0)?.type_id).toBe(3);
    expect(itemAt(next, 'high', 2)?.type_id).toBe(1);
  });

  it('两个都空时原样返回', () => {
    const fit = base();
    expect(swapSlots(fit, 'high', 3, 'high', 4)).toBe(fit);
  });
});
