// @vitest-environment jsdom
import { mount } from '@vue/test-utils';
import { describe, expect, it } from 'vitest';
import i18n from '@/core/i18n';
import type { FitStats } from '@/modules/fitting/domain/engine/esf';
import StatsPanel from '../StatsPanel.vue';
import { useConditions } from '../useConditions';

const layer = { em: 1, thermal: 1, kinetic: 1, explosive: 1 };
const rate = (hp: number) => ({ hp, ehp: hp * 2 });

const stats = {
  ehp: { total: 0 },
  resonance: { shield: layer, armor: layer, hull: layer },
  repairs: { shield: rate(0), armor: rate(102.2), hull: rate(0), passiveShield: rate(5) },
  capacitor: { capacity: 1, rechargeRate: 1000, used: 0, recharge: 0, stable: 100, delta: 0 },
  drones: { bandwidth: 0, bandwidthUsed: 0, bayCapacity: 0, active: 0 },
  navigation: { warpSpeed: 3 },
  sensorType: 'magnetometric',
  scanStrength: 120,
  weaponDps: 100,
  droneDps: 20,
  fighterDps: 0,
  withReload: { total: 110, weapon: 90, fighter: 0 },
} as unknown as FitStats;

const render = () => {
  i18n.global.locale.value = 'en-US';
  return mount(StatsPanel, {
    props: { stats, conditions: useConditions() },
    global: { plugins: [i18n] },
  });
};

describe('StatsPanel', () => {
  it('装甲维修的船默认显示装甲维修量', () => {
    const wrapper = render();
    expect(wrapper.find('.stats-repair-value').text()).toBe('102.2 hp/s');
    expect(wrapper.find('.stats-repair-label').text()).toContain(
      i18n.global.t('fitting.window.repairArmor'),
    );
  });

  it('传感器强度和其他属性同宽，信号类型用带颜色的图标表示', () => {
    const wrapper = render();
    const icon = wrapper.find('.sensor-icon');
    expect(icon.classes()).toContain('sensor-magnetometric');
    expect(icon.attributes('aria-label')).toBe('Magnetometric');
    const cell = wrapper
      .findAll('.stats-cell')
      .find((entry) => entry.find('.sensor-icon').exists())!;
    expect(cell.classes()).not.toContain('is-wide');
    expect(cell.text()).not.toMatch(/magnetometric/i);
  });

  it('DPS 括号里显示计入换弹的数值', () => {
    const text = render().text();
    expect(text).toContain('120.0 (110.0) dps');
    expect(text).toContain('100.0 (90.0) dps');
  });

  it('可以切换维修量显示的层', async () => {
    const wrapper = render();
    const dropdown = wrapper.findComponent({ name: 'Dropdown' });
    const options = dropdown.props('options') as { key: string }[];
    expect(options.map((option) => option.key)).toEqual([
      'shield',
      'armor',
      'hull',
      'passiveShield',
    ]);
    (dropdown.props('onSelect') as (key: string) => void)('passiveShield');
    await wrapper.vm.$nextTick();
    expect(wrapper.find('.stats-repair-value').text()).toBe('5.0 hp/s');
    expect(wrapper.find('.stats-repair-label').text()).toContain(
      i18n.global.t('fitting.window.repairPassiveShield'),
    );
  });

  it('折叠状态在面板重新挂载后保持', async () => {
    const first = render();
    await first.find('.stats-group-head').trigger('click');
    first.unmount();
    expect(render().find('.stats-group-head').attributes('aria-expanded')).toBe('false');
  });
});

describe('StatsPanel 反应装甲开关', () => {
  it('没装反应装甲时不渲染，装了渲染在防御区块', () => {
    expect(render().find('.stats-reactive').exists()).toBe(false);
    i18n.global.locale.value = 'en-US';
    const wrapper = mount(StatsPanel, {
      props: { stats, conditions: useConditions(), showReactive: true },
      global: { plugins: [i18n] },
    });
    const toggle = wrapper.find('.stats-reactive');
    expect(toggle.exists()).toBe(true);
    expect(toggle.text()).toContain(i18n.global.t('fitting.conditions.reactive'));
    expect(toggle.element.parentElement!.textContent).toContain(
      i18n.global.t('fitting.conditions.damage'),
    );
  });
});
