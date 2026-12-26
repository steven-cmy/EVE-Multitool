// @vitest-environment jsdom
import { flushPromises, mount } from '@vue/test-utils';
import { describe, expect, it } from 'vitest';
import type { Fit } from '@eveshipfit/dogma-engine';
import i18n from '@/core/i18n';
import SlotRing from '../SlotRing.vue';

const fit = {
  ship: { type_id: 587 },
  items: [
    {
      slot: { type: 'high', index: 0 },
      type_id: 484,
      state: 'active',
      charge: { type_id: 193 },
      weaponGroup: 1,
    },
  ],
} as unknown as Fit;

const labels = { high: 'High', medium: 'Mid', low: 'Low', rig: 'Rig', subsystem: 'Sub' };

const ring = () =>
  mount(SlotRing, {
    props: {
      fit,
      counts: { high: 2, medium: 0, low: 0, rig: 0, subsystem: 0 },
      names: new Map([[484, '200mm AutoCannon']]),
      emptyLabels: labels,
      shipName: 'Rifter',
      groupToggle: 'ungroup',
    } as never,
    global: { plugins: [i18n], stubs: { ItemTooltip: true } },
  });

describe('SlotRing 悬停按钮', () => {
  it('装了弹药的武器：弹药卸下和信息，再是武器卸下、信息和电源', async () => {
    const wrapper = ring();
    await wrapper.find('[data-slot-kind="high"][data-slot-index="0"]').trigger('mouseenter');
    await flushPromises();
    const actions = wrapper.findAll('.slot-actions [data-action]');
    expect(actions.map((action) => action.attributes('data-action'))).toEqual([
      'unload',
      'charge-info',
      'unfit',
      'info',
      'power',
    ]);
    await actions[0]!.trigger('click');
    await actions[4]!.trigger('click');
    expect(wrapper.emitted('unload')).toEqual([['high', 0]]);
    expect(wrapper.emitted('power')).toEqual([['high', 0]]);
  });

  it('空槽没有按钮；分组开关和组号', async () => {
    const wrapper = ring();
    await wrapper.find('[data-slot-kind="high"][data-slot-index="1"]').trigger('mouseenter');
    expect(wrapper.find('.slot-actions').exists()).toBe(false);
    expect(wrapper.find('.slot-group').attributes('alt')).toBe('1');
    await wrapper.find('[data-test="ring-group-toggle"]').trigger('click');
    expect(wrapper.emitted('toggle-groups')).toHaveLength(1);
  });
});

describe('SlotRing 占位格', () => {
  it('没有的槽位位置画占位：高 6、中低各 8、改装件 3、子系统 4', () => {
    expect(ring().findAll('.ring-vacant')).toHaveLength(6 + 8 + 8 + 3 + 4);
  });
});
