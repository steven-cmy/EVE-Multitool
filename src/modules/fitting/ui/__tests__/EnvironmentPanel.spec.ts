// @vitest-environment jsdom
import { mount } from '@vue/test-utils';
import { describe, expect, it } from 'vitest';
import i18n from '@/core/i18n';
import { loadMessages } from '@/core/i18n/__tests__/messages';
import { ENVIRONMENT_GROUPS } from '@/modules/fitting/domain/environments';
import EnvironmentPanel from '../EnvironmentPanel.vue';

const open = (environment: number[]) =>
  mount(EnvironmentPanel, {
    props: { environment, typeName: (id: number) => `type ${id}` },
    global: { plugins: [i18n], stubs: { Select: true } },
  });

describe('环境影响面板', () => {
  it('添加时换掉不能同时出现的，移除时只去掉那一个', async () => {
    const wrapper = open([30845, 47439]);
    wrapper.findAllComponents({ name: 'Select' })[0]!.vm.$emit('update:value', 47381);
    expect(wrapper.emitted('update')![0]).toEqual([[47439, 47381]]);
    await wrapper.findAll('.env-remove')[0]!.trigger('click');
    expect(wrapper.emitted('update')![1]).toEqual([[47439]]);
  });

  it('SDE 名称表里没有的类型和每个分组都有翻译', () => {
    const { names, groups } = (
      loadMessages('en-US') as {
        fitting: { environment: Record<'names' | 'groups', Record<string, string>> };
      }
    ).fitting.environment;
    for (const group of ENVIRONMENT_GROUPS) {
      expect(groups[group.key]).toBeTruthy();
      for (const { nameID } of group.options) {
        expect(nameID === undefined || Boolean(names[nameID])).toBe(true);
      }
    }
  });
});
