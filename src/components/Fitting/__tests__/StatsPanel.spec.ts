import { mount } from '@vue/test-utils';
import { describe, expect, it } from 'vitest';
import i18n from '@/i18n';
import type { FitStats } from '@/tools/fitting/engine/esf';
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

  it('传感器强度单独占一行，不和扫描分辨率挤在一起', () => {
    const cell = render()
      .findAll('.stats-cell')
      .find((entry) => entry.text().includes('magnetometric'))!;
    expect(cell.classes()).toContain('is-wide');
  });

  it('折叠状态在面板重新挂载后保持', async () => {
    const first = render();
    await first.find('.stats-group-head').trigger('click');
    first.unmount();
    expect(render().find('.stats-group-head').attributes('aria-expanded')).toBe('false');
  });
});
