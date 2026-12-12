// @vitest-environment jsdom
import { mount } from '@vue/test-utils';
import { nextTick } from 'vue';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

type Callback = (entries: { target: Element; isIntersecting: boolean }[]) => void;

let notify: Callback;

beforeEach(() => {
  vi.useFakeTimers();
  vi.resetModules();
  vi.stubGlobal(
    'IntersectionObserver',
    class {
      constructor(callback: Callback) {
        notify = callback;
      }
      observe() {}
      unobserve() {}
    },
  );
});

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

const mountRow = async () => {
  const { default: LazyRow } = await import('../LazyRow.vue');
  return mount(LazyRow, { slots: { default: '<span class="content">row</span>' } });
};

describe('LazyRow', () => {
  it('滚到附近并停留后才渲染内容，之后一直保留', async () => {
    const row = await mountRow();
    expect(row.find('.content').exists()).toBe(false);
    notify([{ target: row.element, isIntersecting: true }]);
    vi.advanceTimersByTime(200);
    await nextTick();
    expect(row.find('.content').exists()).toBe(true);
    notify([{ target: row.element, isIntersecting: false }]);
    await nextTick();
    expect(row.find('.content').exists()).toBe(true);
  });

  it('快速滚过的行不渲染', async () => {
    const row = await mountRow();
    notify([{ target: row.element, isIntersecting: true }]);
    vi.advanceTimersByTime(50);
    notify([{ target: row.element, isIntersecting: false }]);
    vi.advanceTimersByTime(500);
    await nextTick();
    expect(row.find('.content').exists()).toBe(false);
  });
});
