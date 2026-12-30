// @vitest-environment node
import { describe, expect, it } from 'vitest';
import { dragFlight, keyFlight, placeOf } from '../flight';
import type { Flight } from '../ModelScene';

const BOTH = { docks: true, warps: true };
const NONE = { docks: false, warps: false };

describe('飞行滑杆', () => {
  it('中间一段是航速，两头是停靠和跃迁', () => {
    expect([5, 50, 95].map((at) => dragFlight(0.3, at, BOTH))).toEqual([0, 0.5, 1]);
    expect((['docked', 0, 0.5, 1, 'warp'] as Flight[]).map(placeOf)).toEqual([0, 5, 50, 95, 100]);
  });

  it('拖过中间才吸进两头，吸住以后要拖出更远才放开', () => {
    expect(dragFlight(1, 97.5, BOTH)).toBe(1);
    expect(dragFlight(1, 98, BOTH)).toBe('warp');
    expect(dragFlight('warp', 96.1, BOTH)).toBe('warp');
    expect(dragFlight('warp', 96, BOTH)).toBe(1);
    expect(dragFlight(0, 2.5, BOTH)).toBe(0);
    expect(dragFlight(0, 2, BOTH)).toBe('docked');
    expect(dragFlight('docked', 3.9, BOTH)).toBe('docked');
    expect(dragFlight('docked', 4, BOTH)).toBe(0);
  });

  it('没有停靠、跃迁的停在航速的两头', () => {
    expect([0, 100].map((at) => dragFlight(0.5, at, NONE))).toEqual([0, 1]);
    expect(keyFlight(0, 'ArrowLeft', false, NONE)).toBe(0);
    expect(keyFlight(1, 'ArrowRight', false, NONE)).toBe(1);
  });

  it('方向键一次 5%，按住不放停在两头，再按一下才进去', () => {
    expect(keyFlight(0.5, 'ArrowRight', false, BOTH)).toBe(0.55);
    expect(keyFlight(0.5, 'ArrowDown', true, BOTH)).toBe(0.45);
    expect(keyFlight(0.98, 'ArrowRight', true, BOTH)).toBe(1);
    expect(keyFlight(1, 'ArrowRight', true, BOTH)).toBe(1);
    expect(keyFlight(1, 'ArrowRight', false, BOTH)).toBe('warp');
    expect(keyFlight('warp', 'ArrowLeft', true, BOTH)).toBe('warp');
    expect(keyFlight('warp', 'ArrowLeft', false, BOTH)).toBe(1);
    expect(keyFlight(0, 'ArrowLeft', true, BOTH)).toBe(0);
    expect(keyFlight(0, 'ArrowLeft', false, BOTH)).toBe('docked');
    expect(keyFlight('docked', 'ArrowRight', false, BOTH)).toBe(0);
  });

  it('不管的键不拦', () => {
    expect(keyFlight(0.5, 'Tab', false, BOTH)).toBeUndefined();
  });
});
