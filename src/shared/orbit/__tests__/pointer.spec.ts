// @vitest-environment jsdom
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { attachMapPointer } from '../pointer';

let canvas: HTMLElement;
let detach: () => void;
const events = { press: vi.fn(), click: vi.fn(), doubleClick: vi.fn(), menu: vi.fn() };

const fire = (type: string, x: number, y: number, init: Record<string, unknown> = {}) => {
  const event = new MouseEvent(type, { clientX: x, clientY: y, button: Number(init.button ?? 0) });
  Object.assign(event, { pointerId: init.id ?? 1, pointerType: init.touch ? 'touch' : 'mouse' });
  canvas.dispatchEvent(event);
};
const tap = (x: number, y: number, init?: Record<string, unknown>) => {
  fire('pointerdown', x, y, init);
  fire('pointerup', x, y, init);
};

beforeEach(() => {
  vi.useFakeTimers();
  Object.values(events).forEach((fn) => fn.mockReset());
  canvas = document.createElement('div');
  canvas.getBoundingClientRect = () => ({ left: 100, top: 50 }) as DOMRect;
  detach = attachMapPointer(canvas, events);
});
afterEach(() => {
  detach();
  vi.useRealTimers();
});

it('左键单击给出画布内的坐标，很快再点一次是双击', () => {
  tap(110, 70);
  expect(events.click).toHaveBeenCalledExactlyOnceWith(10, 20, { ctrl: false, shift: false });
  vi.advanceTimersByTime(200);
  tap(112, 70);
  expect(events.doubleClick).toHaveBeenCalledExactlyOnceWith(12, 20, {
    ctrl: false,
    shift: false,
  });
  expect(events.click).toHaveBeenCalledTimes(1);
});

it('隔得久或离得远的两次点按是两次单击', () => {
  tap(110, 70);
  vi.advanceTimersByTime(600);
  tap(110, 70);
  tap(180, 70);
  expect(events.click).toHaveBeenCalledTimes(3);
  expect(events.doubleClick).not.toHaveBeenCalled();
});

it('右键单击打开菜单，右键拖动不打开', () => {
  tap(110, 70, { button: 2 });
  expect(events.menu).toHaveBeenCalledExactlyOnceWith(10, 20, { x: 110, y: 70 });
  fire('pointerdown', 110, 70, { button: 2 });
  fire('pointermove', 160, 70, { button: 2 });
  // 拖一圈回到原处也还是拖动
  fire('pointermove', 110, 70, { button: 2 });
  fire('pointerup', 110, 70, { button: 2 });
  expect(events.menu).toHaveBeenCalledTimes(1);
  expect(events.click).not.toHaveBeenCalled();
});

it('左键拖动不算点击', () => {
  fire('pointerdown', 110, 70);
  fire('pointermove', 140, 70);
  fire('pointerup', 140, 70);
  expect(events.click).not.toHaveBeenCalled();
});

it('触屏长按打开菜单，松手不再算点击；手指移动过就不打开', () => {
  fire('pointerdown', 110, 70, { touch: true });
  vi.advanceTimersByTime(600);
  fire('pointerup', 110, 70, { touch: true });
  expect(events.menu).toHaveBeenCalledTimes(1);
  expect(events.click).not.toHaveBeenCalled();
  fire('pointerdown', 110, 70, { touch: true });
  fire('pointermove', 140, 70, { touch: true });
  vi.advanceTimersByTime(600);
  expect(events.menu).toHaveBeenCalledTimes(1);
});

it('双指操作不触发点击和菜单', () => {
  fire('pointerdown', 110, 70, { touch: true, id: 1 });
  fire('pointerdown', 150, 70, { touch: true, id: 2 });
  vi.advanceTimersByTime(600);
  fire('pointerup', 150, 70, { touch: true, id: 2 });
  fire('pointerup', 110, 70, { touch: true, id: 1 });
  expect(events.click).not.toHaveBeenCalled();
  expect(events.menu).not.toHaveBeenCalled();
});

it('浏览器自己的右键菜单被挡住', () => {
  const event = new MouseEvent('contextmenu', { cancelable: true });
  canvas.dispatchEvent(event);
  expect(event.defaultPrevented).toBe(true);
});

it('长按打开菜单后，松手不再补鼠标点击；普通点按不受影响', () => {
  const release = () => {
    const event = new Event('touchend', { cancelable: true });
    canvas.dispatchEvent(event);
    return event.defaultPrevented;
  };
  fire('pointerdown', 20, 20, { touch: true });
  vi.advanceTimersByTime(600);
  fire('pointerup', 20, 20, { touch: true });
  expect(events.menu).toHaveBeenCalledOnce();
  expect(release()).toBe(true);
  tap(20, 20, { touch: true });
  expect(release()).toBe(false);
});
