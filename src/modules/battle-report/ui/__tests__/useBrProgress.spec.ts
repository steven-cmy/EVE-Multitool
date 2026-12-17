// @vitest-environment jsdom
import { mount } from '@vue/test-utils';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { defineComponent, h } from 'vue';
import { useBrProgress } from '../useBrProgress';

const setup = () => {
  let tracker!: ReturnType<typeof useBrProgress>;
  mount(
    defineComponent({
      setup() {
        tracker = useBrProgress();
        return () => h('div');
      },
    }),
  );
  return tracker;
};

describe('进度的显示时机', () => {
  afterEach(() => vi.useRealTimers());

  it('超过 600ms 才显示，之后每 100ms 最多换一次，全部结束才清掉', () => {
    vi.useFakeTimers();
    const { progress, begin, report, end } = setup();
    begin();
    report({ stage: 'window', done: 1, total: 5 });
    vi.advanceTimersByTime(599);
    expect(progress.value).toBeNull();
    vi.advanceTimersByTime(1);
    expect(progress.value?.done).toBe(1);
    report({ stage: 'window', done: 2, total: 5 });
    report({ stage: 'window', done: 3, total: 5 });
    expect(progress.value?.done).toBe(1);
    vi.advanceTimersByTime(100);
    expect(progress.value?.done).toBe(3);
    begin();
    end();
    expect(progress.value?.done).toBe(3);
    end();
    expect(progress.value).toBeNull();
  });

  it('没有任务在做时报上来的不显示', () => {
    vi.useFakeTimers();
    const { progress, report } = setup();
    report({ stage: 'labels', done: 1, total: 2 });
    vi.advanceTimersByTime(1000);
    expect(progress.value).toBeNull();
  });
});
