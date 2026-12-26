// @vitest-environment jsdom
import { flushPromises, mount } from '@vue/test-utils';
import { describe, expect, it } from 'vitest';
import type { Fit } from '@eveshipfit/dogma-engine';
import i18n from '@/core/i18n';
import { endFitDrag, startFitDrag } from '../dragState';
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

  it('空槽没有按钮；组号', async () => {
    const wrapper = ring();
    await wrapper.find('[data-slot-kind="high"][data-slot-index="1"]').trigger('mouseenter');
    expect(wrapper.find('.slot-actions').exists()).toBe(false);
    expect(wrapper.find('.slot-group').attributes('alt')).toBe('1');
  });
});

describe('SlotRing 占位格', () => {
  it('没有的槽位位置画占位：高 6、中低各 8、改装件 3；子系统不画', () => {
    expect(ring().findAll('.ring-vacant')).toHaveLength(6 + 8 + 8 + 3);
  });
});

describe('SlotRing 缺子系统、模式和服务槽', () => {
  const mountRing = (props: object) =>
    mount(SlotRing, {
      props: {
        fit,
        counts: { high: 0, medium: 0, low: 0, rig: 0, subsystem: 0, service: 0 },
        names: new Map(),
        emptyLabels: labels,
        shipName: 'Loki',
        ...props,
      } as never,
      global: { plugins: [i18n], stubs: { ItemTooltip: true } },
    });
  const top = (element: { attributes: (name: string) => string | undefined }) =>
    Number(/top: ([\d.]+)%/.exec(element.attributes('style') ?? '')?.[1]);

  it('没有对应槽位的装备留在原位，不接收拖放', async () => {
    const wrapper = mountRing({ over: new Set(['high-0']), overLabel: '没有槽位' });
    const slot = wrapper.find('[data-slot-kind="high"]');
    expect(slot.classes()).toContain('is-over');
    expect(slot.attributes('aria-label')).toContain('没有槽位');
    expect(wrapper.findAll('.ring-vacant')).toHaveLength(7 + 8 + 8 + 3);
    await slot.trigger('drop', {
      dataTransfer: {
        getData: () => JSON.stringify({ kind: 'type', typeID: 484, slotKind: 'high' }),
      },
    });
    expect(wrapper.emitted('drop')).toBeUndefined();
  });

  it('子系统按类型落位：缺核心时，核心的空位在最下面', () => {
    const wrapper = mountRing({
      fit: {
        ship: { type_id: 29990 },
        items: [2, 3, 4].map((type_id, index) => ({
          slot: { type: 'subsystem', index },
          type_id,
          state: 'active',
        })),
      },
      counts: { high: 0, medium: 0, low: 0, rig: 0, subsystem: 4, service: 0 },
      subsystemSlots: new Map([
        [2, 126],
        [3, 127],
        [4, 128],
      ]),
    });
    const order = wrapper
      .findAll('[data-slot-kind="subsystem"]')
      .sort((a, b) => top(a) - top(b))
      .map((slot) => slot.attributes('data-slot-index'));
    expect(order).toEqual(['2', '1', '0', '3']);
    expect(wrapper.find('.slot-empty-icon').attributes('src')).toContain('81_64_11');
    // 子系统的空槽图标顶边朝圆心（和游戏一致），其他槽位的朝外
    expect(wrapper.find('.slot-empty-icon').classes()).toContain('is-inward');
    const other = mountRing({
      counts: { high: 1, medium: 0, low: 0, rig: 1, subsystem: 0, service: 0 },
    });
    expect(other.findAll('.slot-empty-icon.is-inward')).toHaveLength(0);
  });

  it('模式从上到下是防御、狙击、推进', () => {
    const wrapper = mountRing({
      modes: [
        { typeID: 1, name: 'Defense', stance: 'defense' },
        { typeID: 2, name: 'Propulsion', stance: 'speed' },
        { typeID: 3, name: 'Sharpshooter', stance: 'sniper' },
      ],
    });
    expect(wrapper.findAll('.slot-mode').map((mode) => mode.attributes('aria-label'))).toEqual([
      'Defense',
      'Sharpshooter',
      'Propulsion',
    ]);
  });

  it('建筑的服务槽画满 8 个位置', () => {
    const wrapper = mountRing({
      counts: { high: 0, medium: 0, low: 0, rig: 0, subsystem: 0, service: 3 },
    });
    expect(wrapper.findAll('[data-slot-kind="service"]')).toHaveLength(3);
    expect(wrapper.findAll('.ring-service-vacant')).toHaveLength(5);
  });
});

describe('SlotRing 拖动和悬停预览', () => {
  const at = (wrapper: ReturnType<typeof ring>, index: number) =>
    wrapper.find(`[data-slot-kind="high"][data-slot-index="${index}"]`);

  it('装备可以拖到同类的空槽', async () => {
    const wrapper = ring();
    const payload = { kind: 'slot', typeID: 484, fromKind: 'high', fromIndex: 0 };
    await at(wrapper, 1).trigger('drop', {
      dataTransfer: { getData: () => JSON.stringify(payload) },
    });
    expect(wrapper.emitted('drop')).toEqual([['high', 1, payload]]);
  });

  it('拖动时不显示浮窗和按钮', async () => {
    const wrapper = ring();
    await at(wrapper, 0).trigger('mouseenter');
    await flushPromises();
    expect(document.querySelector('.slot-tip')).not.toBeNull();
    startFitDrag({ source: 'ring', typeID: 484, fromKind: 'high', fromIndex: 0 });
    await flushPromises();
    expect(document.querySelector('.slot-tip')).toBeNull();
    expect(wrapper.find('.slot-actions').exists()).toBe(false);
    endFitDrag();
  });

  it('要装的装备淡显在空槽里；装不上时写出原因', async () => {
    const wrapper = ring();
    await wrapper.setProps({ ghost: { kind: 'high', index: 1, typeID: 485 } } as never);
    expect(at(wrapper, 1).find('.is-ghost').exists()).toBe(true);
    await wrapper.setProps({ ghost: undefined, blocked: '没有空位' } as never);
    expect(wrapper.find('.is-ghost').exists()).toBe(false);
    expect(wrapper.find('.ring-blocked').text()).toBe('没有空位');
  });
});
