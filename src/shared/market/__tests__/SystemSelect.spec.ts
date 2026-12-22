// @vitest-environment jsdom
import { flushPromises, mount } from '@vue/test-utils';
import { createPinia } from 'pinia';
import { NSelect } from 'naive-ui';
import { describe, expect, it, vi } from 'vitest';
import i18n from '@/core/i18n';
import SystemSelect from '../SystemSelect.vue';

vi.mock('@/core/industry', async (original) => ({
  ...(await original<typeof import('@/core/industry')>()),
  getSystemRow: async (id: number) => [id, `System ${id}`],
  searchSystems: async () => [[30002187, 'Amarr']],
  systemRowName: (row: [number, string]) => row[1],
}));

describe('星系选择', () => {
  it('搜索结果里不混入当前星系，当前星系的名字仍能显示', async () => {
    vi.useFakeTimers();
    const wrapper = mount(SystemSelect, {
      props: { modelValue: 30000142 },
      global: { plugins: [createPinia(), i18n], components: { NSelect } },
    });
    await flushPromises();
    const select = wrapper.findComponent(NSelect);
    select.vm.$emit('search', 'Amarr');
    await vi.advanceTimersByTimeAsync(300);
    await flushPromises();

    expect(select.props('options')).toEqual([{ value: 30002187, label: 'Amarr' }]);
    const fallback = select.props('fallbackOption') as (value: number) => unknown;
    expect(fallback(30000142)).toEqual({ value: 30000142, label: 'System 30000142' });
    vi.useRealTimers();
  });

  it('当前星系不是交易中心时，名字查到后显示名字而不是 ID', async () => {
    const wrapper = mount(SystemSelect, {
      props: { modelValue: 30002054 },
      global: { plugins: [createPinia(), i18n], components: { NSelect } },
    });
    await flushPromises();
    expect(wrapper.text()).toContain('System 30002054');
  });
});
