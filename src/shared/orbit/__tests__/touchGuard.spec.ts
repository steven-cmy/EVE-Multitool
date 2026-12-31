// @vitest-environment jsdom
import { describe, expect, it } from 'vitest';
import { guardMapTouch } from '../touchGuard';

const event = (type: string, touches = 0) => {
  const value = new Event(type, { cancelable: true });
  Object.defineProperty(value, 'touches', { value: Array.from({ length: touches }, () => ({})) });
  return value;
};

describe('地图区域的手势防护', () => {
  it('拦下 iOS 的 gesture 事件和多指 touchmove，单指不拦', () => {
    const box = document.createElement('div');
    const release = guardMapTouch(box);
    for (const type of ['gesturestart', 'gesturechange', 'gestureend']) {
      const value = event(type);
      box.dispatchEvent(value);
      expect(value.defaultPrevented).toBe(true);
    }
    const pinch = event('touchmove', 2);
    box.dispatchEvent(pinch);
    expect(pinch.defaultPrevented).toBe(true);
    const drag = event('touchmove', 1);
    box.dispatchEvent(drag);
    expect(drag.defaultPrevented).toBe(false);
    release();
    const after = event('gesturestart');
    box.dispatchEvent(after);
    expect(after.defaultPrevented).toBe(false);
    const afterPinch = event('touchmove', 2);
    box.dispatchEvent(afterPinch);
    expect(afterPinch.defaultPrevented).toBe(false);
  });

  it('不能取消的事件不会报错', () => {
    const box = document.createElement('div');
    const release = guardMapTouch(box);
    const value = new Event('gesturestart');
    expect(() => box.dispatchEvent(value)).not.toThrow();
    release();
  });
});
