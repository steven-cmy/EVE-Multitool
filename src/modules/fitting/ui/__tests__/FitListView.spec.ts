// @vitest-environment jsdom
import { mount } from '@vue/test-utils';
import { describe, expect, it } from 'vitest';
import type { Fit } from '@eveshipfit/dogma-engine';
import i18n from '@/core/i18n';
import FitListView from '../FitListView.vue';

/** 列表模式的交互按 PyFa：状态列点击、点空槽、双击移除、Delete 键 */

const fit: Fit = {
  ship_type_id: 24698,
  items: [
    { type_id: 2410, slot: { type: 'high', index: 0 }, state: 'active' },
    { type_id: 2410, slot: { type: 'high', index: 1 }, state: 'active' },
    { type_id: 2410, slot: { type: 'high', index: 2 }, state: 'active' },
    { type_id: 380, slot: { type: 'medium', index: 0 }, state: 'online' },
  ],
} as unknown as Fit;

const titles = { high: 'High', medium: 'Mid', low: 'Low', rig: 'Rig', subsystem: 'Sub' };

const mountList = () =>
  mount(FitListView, {
    props: {
      fit,
      counts: { high: 4, medium: 2, low: 0, rig: 0, subsystem: 0 },
      names: new Map([
        [2410, 'Heavy Missile Launcher II'],
        [380, 'Large Shield Extender II'],
      ]),
      titles,
      emptyLabels: titles,
      stateLabels: { offline: 'Off', online: 'On', active: 'Active', overload: 'Heat' },
      invalid: new Set(['medium-0']),
      modules: { 'high-0': { cpu: 41.3, power: 94.5, capPerSecond: 0, range: 78600, falloff: 0 } },
    } as never,
    global: { plugins: [i18n] },
  });

const rows = (wrapper: ReturnType<typeof mountList>) =>
  wrapper.findAll('.fit-list-row:not(.is-header)');

describe('FitListView', () => {
  it('draws rack headers, slot rows and number columns', () => {
    const wrapper = mountList();
    expect(wrapper.findAll('.fit-list-rack').map((rack) => rack.text())).toEqual([
      'High3/4',
      'Mid1/2',
    ]);
    expect(rows(wrapper)).toHaveLength(6);
    expect(rows(wrapper)[0]!.text()).toContain('94.5');
    expect(rows(wrapper)[0]!.text()).toContain('78.6 km');
    expect(rows(wrapper)[4]!.classes()).toContain('is-invalid');
  });

  it('state column: left, right, ctrl and alt clicks', async () => {
    const wrapper = mountList();
    const state = rows(wrapper)[1]!.find('.is-state');
    await state.trigger('click');
    await state.trigger('contextmenu');
    await state.trigger('click', { ctrlKey: true });
    await state.trigger('click', { altKey: true });
    expect(wrapper.emitted('state')).toEqual([
      ['high', 1, 'left', false],
      ['high', 1, 'right', false],
      ['high', 1, 'ctrl', false],
      ['high', 1, 'left', true],
    ]);
  });

  it('middle click sets offline and stops the browser autoscroll that would swallow it', async () => {
    const wrapper = mountList();
    const state = rows(wrapper)[1]!.find('.is-state');
    const down = new MouseEvent('mousedown', { button: 1, bubbles: true, cancelable: true });
    state.element.dispatchEvent(down);
    expect(down.defaultPrevented).toBe(true);
    state.element.dispatchEvent(new MouseEvent('auxclick', { button: 1, bubbles: true }));
    expect(wrapper.emitted('state')).toEqual([['high', 1, 'ctrl', false]]);
  });

  it('clicking an empty slot browses, double click removes a module', async () => {
    const wrapper = mountList();
    await rows(wrapper)[0]!.trigger('click');
    await rows(wrapper)[3]!.trigger('click');
    await rows(wrapper)[0]!.trigger('dblclick');
    await rows(wrapper)[1]!.trigger('dblclick', { altKey: true });
    expect(wrapper.emitted('remove')).toEqual([
      [[{ kind: 'high', index: 0 }], false],
      [[{ kind: 'high', index: 1 }], true],
    ]);
    expect(wrapper.emitted('browse')).toEqual([['high', 3]]);
  });

  it('Delete removes the focused row and shows the weapon group', async () => {
    const wrapper = mountList();
    await rows(wrapper)[2]!.trigger('keydown', { key: 'Delete' });
    expect(wrapper.emitted('remove')).toEqual([[[{ kind: 'high', index: 2 }], false]]);
    expect(wrapper.find('.fit-list-group').exists()).toBe(false);
  });
});
