// @vitest-environment jsdom
import { mount } from '@vue/test-utils';
import { createPinia } from 'pinia';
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
    global: { plugins: [createPinia(), i18n] },
  });
};

describe('StatsPanel', () => {
  it('装甲维修的船默认显示装甲维修量', () => {
    const wrapper = render();
    expect(wrapper.find('.stats-repair-value').text()).toBe('204.4 ehp/s');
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
    const dropdown = wrapper
      .findAllComponents({ name: 'Dropdown' })
      .find((entry) =>
        (entry.props('options') as { key: string }[]).some((option) => option.key === 'armor'),
      )!;
    const options = dropdown.props('options') as { key: string }[];
    expect(options.map((option) => option.key)).toEqual([
      'shield',
      'armor',
      'hull',
      'passiveShield',
    ]);
    (dropdown.props('onSelect') as (key: string) => void)('passiveShield');
    await wrapper.vm.$nextTick();
    expect(wrapper.find('.stats-repair-value').text()).toBe('10.0 ehp/s');
    expect(wrapper.find('.stats-repair-label').text()).toContain(
      i18n.global.t('fitting.window.repairPassiveShield'),
    );
  });

  it('建筑显示功率状态、燃料和安全等级，不显示航行和无人机', async () => {
    i18n.global.locale.value = 'en-US';
    const conditions = useConditions();
    const wrapper = mount(StatsPanel, {
      props: {
        stats: {
          ...stats,
          structure: { fullPower: true, fuelPerHour: 7.5, fuelToOnline: 540, securityBlocked: 1 },
        } as unknown as FitStats,
        conditions,
      },
      global: { plugins: [createPinia(), i18n] },
    });
    const text = wrapper.text();
    expect(text).toContain('Full power');
    expect(text).toContain('5,400');
    expect(text).toContain('Modules that cannot be online');
    expect(text).not.toContain(i18n.global.t('fitting.panel.navigation'));
    const dropdown = wrapper
      .findAllComponents({ name: 'Dropdown' })
      .find((entry) =>
        (entry.props('options') as { key: string }[]).some((option) => option.key === 'low_sec'),
      )!;
    (dropdown.props('onSelect') as (key: string) => void)('low_sec');
    expect(conditions.structureSecurity.value).toBe('low_sec');
    expect(render().text()).not.toContain('Full power');
  });

  it('要求量子芯的建筑显示有没有装', async () => {
    i18n.global.locale.value = 'en-US';
    const core = { typeID: 56201, name: 'Core', installed: false };
    const wrapper = mount(StatsPanel, {
      props: {
        stats: {
          ...stats,
          structure: { fullPower: false, fuelPerHour: 0, fuelToOnline: 0, securityBlocked: 0 },
        } as unknown as FitStats,
        conditions: useConditions(),
        core,
      },
      global: { plugins: [createPinia(), i18n] },
    });
    expect(wrapper.text()).toContain('Not installed');
    await wrapper.setProps({ core: { ...core, installed: true } });
    expect(wrapper.text()).not.toContain('Not installed');
  });

  it('折叠状态在面板重新挂载后保持', async () => {
    const first = render();
    await first.find('.stats-group-head').trigger('click');
    first.unmount();
    expect(render().find('.stats-group-open').attributes('aria-expanded')).toBe('false');
  });
});

describe('StatsPanel 点数值换单位', () => {
  it('点任意一个血量，整个防御区一起在有效值和原始值之间切换', async () => {
    const wrapper = render();
    await wrapper.setProps({
      stats: {
        ...stats,
        shieldHp: 100,
        armorHp: 200,
        hullHp: 300,
        ehp: { shield: 150, armor: 800, hull: 450, total: 1400 },
      } as unknown as FitStats,
    });
    const texts = () => [
      wrapper.find('.stats-group-summary.stats-unit').text(),
      ...wrapper.findAll('.stats-layer .stats-value').map((entry) => entry.text()),
      wrapper.find('.stats-repair-value').text(),
    ];
    expect(texts()).toEqual(['1,400 ehp', '150 ehp', '800 ehp', '450 ehp', '204.4 ehp/s']);
    await wrapper.find('.stats-layer-hp').trigger('click');
    expect(texts()).toEqual(['600 hp', '100 hp', '200 hp', '300 hp', '102.2 hp/s']);
    await wrapper.find('.stats-group-summary.stats-unit').trigger('click');
    expect(texts()[0]).toBe('1,400 ehp');
  });

  it('质量在 t 和 kg 之间切换；抗性悬停显示两位小数', async () => {
    const wrapper = render();
    await wrapper.setProps({
      stats: {
        ...stats,
        mass: 15_331_250,
        resonance: { ...stats.resonance, armor: { ...layer, em: 0.25678 } },
      } as unknown as FitStats,
    });
    const mass = () => wrapper.find('button.stats-value.stats-unit');
    expect(mass().text()).toBe('15,331.25 t');
    await mass().trigger('click');
    expect(mass().text()).toBe('15,331,250 kg');
    await mass().trigger('click');
    const resist = wrapper.findAll('.stats-layer')[1]!.find('.stats-resist');
    expect(resist.text()).toBe('74 %');
    expect(resist.attributes('aria-description')).toContain('74.32%');
  });
});

describe('StatsPanel 预览', () => {
  it('显示装上后的结果，变好的绿、变差的红，没变的不变色', async () => {
    const wrapper = render();
    const base = { ...stats, signatureRadius: 283, maxSpeed: 293.8, mass: 11_520_000 } as FitStats;
    await wrapper.setProps({ stats: base });
    expect(wrapper.find('.is-better, .is-worse').exists()).toBe(false);
    await wrapper.setProps({
      preview: { ...base, signatureRadius: 1663, maxSpeed: 2451.5 },
    });
    expect(wrapper.findAll('.is-worse').map((entry) => entry.text())).toEqual(['1,663 m']);
    expect(wrapper.findAll('.is-better').map((entry) => entry.text())).toEqual(['2,451.5 m/s']);
    await wrapper.setProps({ preview: undefined });
    expect(wrapper.text()).toContain('283 m');
  });
});

describe('StatsPanel 反应装甲开关', () => {
  it('没装反应装甲时不渲染，装了渲染在防御区块', () => {
    expect(render().find('.stats-reactive').exists()).toBe(false);
    i18n.global.locale.value = 'en-US';
    const wrapper = mount(StatsPanel, {
      props: { stats, conditions: useConditions(), showReactive: true },
      global: { plugins: [createPinia(), i18n] },
    });
    const toggle = wrapper.find('.stats-reactive');
    expect(toggle.exists()).toBe(true);
    expect(toggle.text()).toContain(i18n.global.t('fitting.conditions.reactive'));
    expect(toggle.element.parentElement!.textContent).toContain(
      i18n.global.t('fitting.conditions.damage'),
    );
  });
});

describe('StatsPanel 伤害类型菜单', () => {
  it('均匀在最上、自定义在最下，其余分子菜单，选中后写入占比', async () => {
    i18n.global.locale.value = 'en-US';
    const conditions = useConditions();
    const wrapper = mount(StatsPanel, {
      props: { stats, conditions },
      global: { plugins: [createPinia(), i18n] },
    });
    const dropdown = wrapper
      .findAllComponents({ name: 'Dropdown' })
      .find((entry) =>
        (entry.props('options') as { key: string }[]).some((option) => option.key === 'uniform'),
      )!;
    const options = dropdown.props('options') as { key: string; children?: unknown[] }[];
    expect(options.map((option) => option.key)).toEqual([
      'uniform',
      'single',
      'npc',
      'ammo',
      'custom',
    ]);
    (dropdown.props('onSelect') as (key: string) => void)('npc:guristas');
    await wrapper.vm.$nextTick();
    expect(conditions.damage.value.kinetic).toBeCloseTo(7413 / 9241);
    expect(conditions.damage.value.em).toBe(0);
    conditions.setDamagePreset('uniform');
  });
});
