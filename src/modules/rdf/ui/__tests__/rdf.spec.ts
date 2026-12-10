import { mount } from '@vue/test-utils';
import naive from 'naive-ui';
import { describe, expect, it } from 'vitest';
import { nextTick } from 'vue';
import i18n from '@/core/i18n';
import RDFView from '../RDFView.vue';

const mountView = () => mount(RDFView, { global: { plugins: [i18n, naive] } });

describe('猖獗无人机计算器', () => {
  it('什么都没填时不显示 NaN', () => {
    expect(mountView().text()).not.toContain('NaN');
  });

  it('展开明细表、DPS 留空或清空时也不显示 NaN', async () => {
    const wrapper = mountView();
    const [rampancy, dps] = wrapper.findAll('.n-input-number input');
    await rampancy!.setValue('40');
    await rampancy!.trigger('blur');
    await wrapper.findComponent({ name: 'Select' }).vm.$emit('update:value', 1);
    await wrapper.find('.n-collapse-item__header-main').trigger('click');
    await dps!.setValue('1000');
    await dps!.trigger('blur');
    await dps!.setValue('');
    await dps!.trigger('blur');
    await nextTick();
    expect(wrapper.text()).not.toContain('NaN');
    expect(wrapper.text()).not.toContain('Infinity');
  });
});
