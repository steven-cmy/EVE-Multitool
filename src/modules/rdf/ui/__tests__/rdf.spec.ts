// @vitest-environment jsdom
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

  /** 明细表第 wave 波一行：[波数, 累计数据, 本波数据, 累计 ISK, 本波 ISK, 本波 EHP, DPS] */
  const rowOf = async (rampancy: string, modifier: number, wave: number) => {
    const wrapper = mountView();
    const [input] = wrapper.findAll('.n-input-number input');
    await input!.setValue(rampancy);
    await input!.trigger('blur');
    await wrapper.findComponent({ name: 'Select' }).vm.$emit('update:value', modifier);
    await wrapper.find('.n-collapse-item__header-main').trigger('click');
    await nextTick();
    return wrapper
      .findAll('tbody tr')
      [wave - 1]!.findAll('td')
      .map((c) => c.text());
  };

  // 数据表（高档 Critical，FE 24，地区修正 1.1）：累计数据 / 总 ISK / EHP / 基础 DPS × 1.1
  it.each([
    [1, '48', '9600000', '36,200', '1,403.6'],
    [25, '15,600', '3120000000', '905,000', '35,090'],
    [50, '61,200', '12240000000', '1,810,000', '70,180'],
    [100, '242,400', '48480000000', '3,620,000', '140,360'],
  ])('与数据表一致：高档 Critical 第 %i 波', async (wave, total, isk, ehp, dps) => {
    const cells = await rowOf('72', 1.1, wave);
    expect(cells[1]).toBe(total);
    expect(cells[3]).toContain(isk);
    expect(cells[5]).toBe(ehp);
    expect(cells[6]).toBe(dps);
  });

  it('与数据表一致：中档 Critical 第 100 波总奖励 40.4B（FE 20），低档 Minimal 4.04B（FE 2）', async () => {
    expect((await rowOf('72', 1, 100))[3]).toContain('40400000000');
    expect((await rowOf('0', 0.9, 100))[3]).toContain('4040000000');
  });

  it('商店兑换表：Data Dump 按固定回收价折算，并算出本次收益可兑换的数量', async () => {
    const wrapper = mountView();
    const [input] = wrapper.findAll('.n-input-number input');
    await input!.setValue('72');
    await input!.trigger('blur');
    await wrapper.findComponent({ name: 'Select' }).vm.$emit('update:value', 1.1);
    await nextTick();
    const headers = wrapper.findAll('.n-collapse-item__header-main');
    await headers[1]!.trigger('click');
    await nextTick();
    const rows = wrapper.findAll('tbody tr').map((r) => r.findAll('td').map((c) => c.text()));
    const row = rows.find((r) => r[0]!.includes('Tracking Link'))!;
    // 60M ISK + 600 × 200,000 = 180M；每个 Data Dump 的商店 ISK 为 100,000；第 100 波累计 242,400 → 可兑 404 件
    expect(row.slice(1)).toEqual(['60,000,000', '600', '100,000', '180,000,000', '404']);
    const aug = rows.find((r) => r[0]!.includes('Link Augmentor'))!;
    expect(aug.slice(1, 5)).toEqual(['30,000,000', '300', '100,000', '90,000,000']);
    expect(wrapper.text()).toContain('200,000 ISK');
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
