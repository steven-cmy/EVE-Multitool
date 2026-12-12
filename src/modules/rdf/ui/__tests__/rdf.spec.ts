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

  it('与数据表一致：高安 Critical 第 25 波的累计数据、EHP、DPS 与总奖励', async () => {
    const wrapper = mountView();
    const [rampancy] = wrapper.findAll('.n-input-number input');
    await rampancy!.setValue('72');
    await rampancy!.trigger('blur');
    await wrapper.findComponent({ name: 'Select' }).vm.$emit('update:value', 1.1);
    await wrapper.find('.n-collapse-item__header-main').trigger('click');
    await nextTick();
    const rows = wrapper.findAll('tbody tr');
    // 第 25 波：累计 RDD 15,600、本波 DPS 31,900 × 1.1、本波 EHP 905,000
    const cells = rows[24]!.findAll('td').map((c) => c.text());
    expect(cells[1]).toBe('15,600');
    expect(cells[5]).toBe('905,000');
    expect(cells[6]).toBe('35,090');
    expect(cells[3]).toContain('3120000000');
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
