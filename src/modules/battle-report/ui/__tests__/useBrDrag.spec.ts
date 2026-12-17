// @vitest-environment jsdom
import { mount } from '@vue/test-utils';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { defineComponent, h } from 'vue';
import { EXCLUDED_SIDE } from '../../domain/sides';
import { useBrDrag } from '../useBrDrag';

const move = vi.fn();
let dropOn: Element | null = null;

const Harness = defineComponent({
  setup() {
    const { dragging, onPointerDown } = useBrDrag(move);
    return () =>
      h('div', [
        h('ul', { 'data-drop-side': 'side-1' }, [
          h('li', { onPointerdown: (e: PointerEvent) => onPointerDown(e, 'a:1', 'side-1') }, [
            h('a', { href: '#zkill' }, 'Alpha'),
          ]),
        ]),
        h('div', { id: 'two', 'data-drop-side': 'side-2' }),
        h('div', { id: 'new', 'data-drop-side': '__new' }),
        h('div', { id: 'out', 'data-drop-side': EXCLUDED_SIDE }),
        h('span', { id: 'state' }, dragging.value ? 'dragging' : 'idle'),
      ]);
  },
});

const fire = (
  target: EventTarget,
  type: string,
  x = 0,
  y = 0,
  pointerType = 'mouse',
): MouseEvent => {
  const event = new MouseEvent(type, {
    bubbles: true,
    cancelable: true,
    clientX: x,
    clientY: y,
    button: 0,
  });
  Object.assign(event, { pointerType, pointerId: 1 });
  Object.defineProperty(event, 'isPrimary', { value: true });
  target.dispatchEvent(event);
  return event;
};

let wrapper: ReturnType<typeof mount>;
const el = (selector: string) => wrapper.element.querySelector(selector) as HTMLElement;
/** 浏览器会不会打开链接：click 没有被 preventDefault */
const clickOpens = () => !fire(el('a'), 'click').defaultPrevented;

beforeEach(() => {
  vi.useFakeTimers();
  move.mockClear();
  dropOn = null;
  document.elementFromPoint = () => dropOn;
  wrapper = mount(Harness, { attachTo: document.body });
});
afterEach(() => {
  wrapper.unmount();
  vi.useRealTimers();
});

const dragTo = (selector: string, pointerType = 'mouse') => {
  fire(el('a'), 'pointerdown', 0, 0, pointerType);
  if (pointerType === 'touch') vi.advanceTimersByTime(300);
  dropOn = el(selector);
  fire(window, 'pointermove', 100, 100, pointerType);
  fire(window, 'pointerup', 100, 100, pointerType);
};

describe('拖拽分团队', () => {
  it('鼠标点一下：打开链接，不移动', () => {
    fire(el('a'), 'pointerdown');
    fire(window, 'pointermove', 2, 2);
    fire(window, 'pointerup', 2, 2);
    expect(clickOpens()).toBe(true);
    expect(move).not.toHaveBeenCalled();
  });

  it('鼠标拖到另一团队：移动，不打开链接；下一次点击照常', () => {
    dragTo('#two');
    expect(clickOpens()).toBe(false);
    expect(move).toHaveBeenCalledWith('a:1', 'side-2');
    fire(el('a'), 'pointerdown');
    fire(window, 'pointerup');
    expect(clickOpens()).toBe(true);
  });

  it('新建框和排除框', () => {
    dragTo('#new');
    expect(move).toHaveBeenLastCalledWith('a:1', '__new');
    dragTo('#out');
    expect(move).toHaveBeenLastCalledWith('a:1', EXCLUDED_SIDE);
  });

  it('放回原团队或空白处不变', () => {
    dragTo('ul');
    fire(el('a'), 'pointerdown');
    dropOn = null;
    fire(window, 'pointermove', 50, 50);
    fire(window, 'pointerup', 50, 50);
    expect(move).not.toHaveBeenCalled();
  });

  it('Esc 取消，松手带出的 click 仍不打开链接', () => {
    fire(el('a'), 'pointerdown');
    dropOn = el('#two');
    fire(window, 'pointermove', 100, 100);
    window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }));
    fire(window, 'pointerup', 100, 100);
    expect(move).not.toHaveBeenCalled();
    expect(clickOpens()).toBe(false);
  });

  it('触屏轻点：打开链接，不弹菜单处理', () => {
    fire(el('a'), 'pointerdown', 0, 0, 'touch');
    vi.advanceTimersByTime(100);
    fire(window, 'pointerup', 0, 0, 'touch');
    expect(clickOpens()).toBe(true);
    expect(move).not.toHaveBeenCalled();
  });

  it('触屏不满 300ms 就移动：是滚动，不拖', async () => {
    fire(el('a'), 'pointerdown', 0, 0, 'touch');
    vi.advanceTimersByTime(200);
    dropOn = el('#two');
    fire(window, 'pointermove', 0, 20, 'touch');
    vi.advanceTimersByTime(300);
    await wrapper.vm.$nextTick();
    expect(el('#state').textContent).toBe('idle');
    fire(window, 'pointerup', 0, 20, 'touch');
    expect(move).not.toHaveBeenCalled();
  });

  it('触屏长按进入拖拽：拦住长按菜单和页面滚动，拖到目标后移动', async () => {
    fire(el('a'), 'pointerdown', 0, 0, 'touch');
    vi.advanceTimersByTime(300);
    await wrapper.vm.$nextTick();
    expect(el('#state').textContent).toBe('dragging');
    expect(fire(el('a'), 'contextmenu').defaultPrevented).toBe(true);
    const scroll = new Event('touchmove', { bubbles: true, cancelable: true });
    el('a').dispatchEvent(scroll);
    expect(scroll.defaultPrevented).toBe(true);
    dropOn = el('#two');
    fire(window, 'pointermove', 100, 100, 'touch');
    fire(window, 'pointerup', 100, 100, 'touch');
    expect(move).toHaveBeenCalledWith('a:1', 'side-2');
    expect(clickOpens()).toBe(false);
  });
});
