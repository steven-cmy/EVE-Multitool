// @vitest-environment jsdom
import { mount } from '@vue/test-utils';
import { createPinia } from 'pinia';
import { beforeEach, expect, it } from 'vitest';
import i18n from '@/core/i18n';
import type { FitStats } from '@/modules/fitting/domain/engine/esf';
import { readSiteProfiles } from '@/modules/fitting/domain/siteProfiles';
import StatsPanel from '../StatsPanel.vue';
import { applySiteProfile, useConditions } from '../useConditions';

const site = { en: 'Den', zh: '老巢' };
const damage = [0.5, 0.3, 0.2, 0] as const;
beforeEach(() => localStorage.clear());

it('送过来的预设打开装配窗口就在用，刷新后还在，其他条件不变', () => {
  const before = useConditions();
  before.reactiveAdapt.value = false;
  before.save();
  applySiteProfile({ site, room: 2, waves: [1, 2], damage });
  for (let i = 0; i < 2; i++) {
    const conditions = useConditions();
    expect(conditions.damagePreset.value).toBe('site:1');
    expect(conditions.damageProfile.value).toEqual({
      em: 0.5,
      thermal: 0.3,
      kinetic: 0.2,
      explosive: 0,
    });
    expect(conditions.reactiveAdapt.value).toBe(false);
    conditions.save();
  }
});

it('同一个副本的同几波再送一次是更新，不多出一个', () => {
  applySiteProfile({ site, waves: [1], damage });
  applySiteProfile({ site, waves: 'all', damage });
  applySiteProfile({ site, waves: [1], damage: [0, 0, 0, 1] });
  expect(readSiteProfiles().map(({ id, damage: d }) => [id, d[3]])).toEqual([
    ['1', 1],
    ['2', 0],
  ]);
});

it('删掉正在用的回到均匀伤害；删掉别的不影响', () => {
  applySiteProfile({ site, waves: [1], damage });
  applySiteProfile({ site, waves: [2], damage });
  const conditions = useConditions();
  conditions.dropSiteProfile('site:1');
  expect(conditions.damagePreset.value).toBe('site:2');
  conditions.dropSiteProfile('site:2');
  expect(conditions.damagePreset.value).toBe('uniform');
  expect(conditions.damageProfile.value.em).toBe(0.25);
  expect(readSiteProfiles()).toEqual([]);
});

it('正在用的在别的窗口删掉了，打开时回到均匀伤害；存坏了的当作没有', () => {
  applySiteProfile({ site, waves: [1], damage });
  localStorage.removeItem('fitting-site-profiles');
  expect(useConditions().damagePreset.value).toBe('uniform');
  localStorage.setItem('fitting-site-profiles', '[{"id":"1"},3]');
  expect(readSiteProfiles()).toEqual([]);
});

it('菜单里按副本、第几间、第几波列出，可以删除', async () => {
  i18n.global.locale.value = 'en-US';
  applySiteProfile({ site, room: 2, waves: ['sentries', 0, 1], damage });
  const layer = { em: 1, thermal: 1, kinetic: 1, explosive: 1 };
  const rate = { hp: 0, ehp: 0 };
  const stats = {
    ehp: { total: 0 },
    resonance: { shield: layer, armor: layer, hull: layer },
    repairs: { shield: rate, armor: rate, hull: rate, passiveShield: rate },
    capacitor: { capacity: 1, rechargeRate: 1000, used: 0, recharge: 0, stable: 100, delta: 0 },
    drones: { bandwidth: 0, bandwidthUsed: 0, bayCapacity: 0, active: 0 },
    navigation: { warpSpeed: 3 },
    withReload: {},
  } as unknown as FitStats;
  const conditions = useConditions();
  const wrapper = mount(StatsPanel, {
    props: { stats, conditions },
    global: { plugins: [createPinia(), i18n] },
  });
  expect(wrapper.text()).toContain('Den Room 2 Sentry + On arrival + Wave 1');
  type Option = { key: string; children?: Option[] };
  const dropdown = wrapper
    .findAllComponents({ name: 'Dropdown' })
    .find((one) => (one.props('options') as Option[]).some(({ key }) => key === 'site'))!;
  const menu = (dropdown.props('options') as Option[]).find(({ key }) => key === 'site')!;
  const [first, remove] = menu.children!;
  expect(first!.key).toBe('site:1');
  (dropdown.props('onSelect') as (key: string) => void)(remove!.children![0]!.key);
  await wrapper.vm.$nextTick();
  expect(conditions.damagePreset.value).toBe('uniform');
});
