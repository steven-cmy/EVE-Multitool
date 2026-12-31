// @vitest-environment jsdom
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { captureScroll, restoreScroll, watchScroll } from '../scroll';

/** jsdom 没有排版：scrollTo 直接写 scrollTop */
const scrollable = (element: Element) => {
  element.scrollTo = ((to: ScrollToOptions) => {
    element.scrollTop = to.top ?? 0;
    element.scrollLeft = to.left ?? 0;
  }) as never;
  return element;
};

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['requestAnimationFrame', 'cancelAnimationFrame', 'performance'] });
  document.body.innerHTML =
    '<main><div class="panel a"></div><div class="panel b"></div><div class="own" data-own-scroll></div></main>';
  watchScroll();
});
afterEach(() => vi.useRealTimers());

const scroll = (element: Element, top: number) => {
  element.scrollTop = top;
  element.dispatchEvent(new Event('scroll'));
};

it('记下滚动过的面板并放回，自己管位置的列表跳过', () => {
  const second = scrollable(document.querySelector('.b')!);
  scroll(second, 240);
  scroll(document.querySelector('.own')!, 90);
  const marks = captureScroll();
  expect(marks.map(({ selector, index, top }) => [selector, index, top])).toEqual([
    ['', 0, 0],
    ['div.panel', 1, 240],
  ]);

  second.scrollTop = 0;
  restoreScroll(marks.slice(1));
  vi.advanceTimersByTime(50);
  expect(second.scrollTop).toBe(240);
});

it('用户自己滚动后不再放回', () => {
  const second = scrollable(document.querySelector('.b')!);
  restoreScroll([{ selector: 'div.panel', index: 1, top: 240, left: 0 }]);
  window.dispatchEvent(new Event('wheel'));
  vi.advanceTimersByTime(50);
  expect(second.scrollTop).toBe(0);
});
