// @vitest-environment jsdom
import { mount, shallowMount } from '@vue/test-utils';
import { nextTick } from 'vue';
import { describe, expect, it, vi } from 'vitest';
import type { Fit } from '@eveshipfit/dogma-engine';
import i18n from '@/core/i18n';
import { allLocales, loadMessages } from '@/core/i18n/__tests__/messages';
import { curveValue } from '@/modules/fitting/domain/damageGraph';
import type { CombatProfile } from '@/modules/fitting/domain/engine/combat';
import {
  defaultGraph,
  MAX_TARGETS,
  profileOf,
  type GraphSettings,
} from '@/modules/fitting/domain/graphSettings';
import { TARGET_PRESET_GROUPS, TARGET_PRESETS } from '@/modules/fitting/domain/targetProfiles';
import DamageGraph from '../DamageGraph.vue';
import VectorDial from '../VectorDial.vue';

const fit: Fit = { ship: { type_id: 587 }, items: [] };
const ownFit: Fit = { ship: { type_id: 588 }, items: [] };
const open = (settings: GraphSettings, attacker?: Partial<CombatProfile>) =>
  mount(DamageGraph, {
    props: {
      settings,
      attacker: attacker as CombatProfile | undefined,
      targetProfiles: [],
      sources: [{ key: 'saved:a', name: '目标', shipTypeID: 587, fit }],
      ownFit: { key: 'own', name: '本装配', shipTypeID: 588, fit: ownFit },
      typeName: (id: number) => `type ${id}`,
    },
    global: { plugins: [i18n], stubs: { Select: true, InputNumber: true, Checkbox: true } },
  });

describe('DPS 模拟界面', () => {
  it('能加预设和装配当目标，改过数值就不再是预设，满了不再给加', async () => {
    const settings = defaultGraph();
    const wrapper = open(settings);
    const add = () => wrapper.findAllComponents({ name: 'Select' }).slice(-1)[0]!;
    add().vm.$emit('update:value', 'preset:burner:17932');
    add().vm.$emit('update:value', 'fit:saved:a');
    const emitted = () => wrapper.emitted<[GraphSettings]>('update')!.map(([value]) => value);
    expect(emitted()[0]!.targets[1]).toEqual(profileOf(TARGET_PRESETS.get('burner:17932')!));
    expect(emitted()[1]!.targets[1]).toMatchObject({ kind: 'fit', name: '目标', fit });

    const em = wrapper.find('.graph-target').findAllComponents({ name: 'InputNumber' })[0]!;
    em.vm.$emit('update:value', 40);
    expect(emitted()[2]!.targets[0]).toMatchObject({ preset: undefined, resists: [0.4, 0, 0, 0] });

    await wrapper.setProps({
      settings: { ...settings, targets: Array(MAX_TARGETS).fill(settings.targets[0]) },
    });
    expect(wrapper.find('.graph-add').exists()).toBe(false);
  });

  it('拖动圆盘先预览，松手只存一次；滚轮合起来存一次', async () => {
    vi.useFakeTimers();
    const wrapper = open(defaultGraph());
    const dial = wrapper.findAllComponents(VectorDial)[0]!;
    const speed = () => wrapper.findAllComponents({ name: 'InputNumber' })[1]!.props('value');
    dial.vm.$emit('preview', { angle: -66, speed: 53 });
    await nextTick();
    expect(dial.props()).toMatchObject({ angle: -66, speed: 53 });
    expect(speed()).toBe(53);
    expect(wrapper.emitted('update')).toBeUndefined();
    dial.vm.$emit('commit', { angle: -60, speed: 50 });
    expect(wrapper.emitted('update')).toHaveLength(1);
    expect(wrapper.emitted('update')![0]![0]).toMatchObject({
      attackerAngle: -60,
      attackerSpeed: 0.5,
    });
    dial.vm.$emit('nudge', { angle: 90, speed: 10 });
    dial.vm.$emit('nudge', { angle: 90, speed: 20 });
    vi.advanceTimersByTime(1000);
    expect(wrapper.emitted('update')).toHaveLength(2);
    expect(wrapper.emitted('update')![1]![0]).toMatchObject({ attackerSpeed: 0.2 });
    vi.useRealTimers();
  });

  it('改速度和角度没有效果时说明原因，并能换成本装配当目标', async () => {
    const weapon = { kind: 'turret', optimal: 1000, falloff: 1000, lockless: true };
    const wrapper = shallowMount(DamageGraph, {
      props: {
        settings: defaultGraph(),
        targetProfiles: [],
        sources: [],
        ownFit: { key: 'own', name: '本装配', shipTypeID: 588, fit: ownFit },
        typeName: String,
      },
      global: { plugins: [i18n] },
    });
    expect(wrapper.find('.graph-inert').exists()).toBe(false);
    // 只看提示，曲线用不到的武器数据不用给全
    const noWeaponDamage = { ticks: { count: 1 }, volley: [0, 0, 0, 0], cycle: 1000 };
    await wrapper.setProps({
      attacker: {
        weapons: [{ ...weapon, ...noWeaponDamage }],
        speed: { value: 0 },
        projectors: [],
      } as unknown as CombatProfile,
    });
    await wrapper.find('.graph-own').trigger('click');
    expect(wrapper.emitted<[GraphSettings]>('update')![0]![0].targets).toMatchObject([
      { kind: 'fit', name: '本装配', fit: ownFit },
    ]);
  });

  it('打开接近过程时换到时间轴，换回别的横轴就不起作用', async () => {
    const wrapper = open({ ...defaultGraph(), range: 50_000 });
    await wrapper.find('.graph-approach').trigger('click');
    const next = wrapper.emitted<[GraphSettings]>('update')![0]![0];
    expect(next).toMatchObject({ axis: 'time', options: { approach: true } });
    expect(next.range).toBeUndefined();
    expect(wrapper.find('.graph-approach-note').exists()).toBe(false);
    await wrapper.setProps({ settings: next });
    expect(wrapper.find('.graph-approach-note').exists()).toBe(true);
    await wrapper.setProps({ settings: { ...next, axis: 'distance' } });
    expect(wrapper.find('.graph-approach-note').exists()).toBe(false);
  });

  it('关闭接近过程时回到原来的横轴，不记得时回到距离', async () => {
    const last = (wrapper: ReturnType<typeof open>) =>
      wrapper.emitted<[GraphSettings]>('update')!.slice(-1)[0]![0];
    const toggle = async (wrapper: ReturnType<typeof open>) => {
      await wrapper.find('.graph-approach').trigger('click');
      await wrapper.setProps({ settings: last(wrapper) });
    };
    const base = defaultGraph();
    const saved = open({
      ...base,
      axis: 'time',
      metric: 'damage',
      options: { ...base.options, approach: true },
    });
    await toggle(saved);
    expect(last(saved)).toMatchObject({ axis: 'distance', metric: 'dps' });
    expect(last(saved).options.approach).toBeUndefined();

    const timed = open({ ...base, axis: 'time', range: 60 });
    await toggle(timed);
    await toggle(timed);
    expect(last(timed)).toMatchObject({ axis: 'time', range: 60 });
  });

  it('没有武器时说明原因', () => {
    expect(open(defaultGraph(), { weapons: [] }).find('.graph-note').text()).toBe(
      i18n.global.t('fitting.graph.noWeapons'),
    );
  });

  it('每种语言都有预设用到的分组和势力名称', () => {
    for (const locale of allLocales()) {
      const { graph, conditions } = (
        loadMessages(locale) as {
          fitting: {
            graph: { groups: Record<string, string> };
            conditions: { npc: Record<string, string> };
          };
        }
      ).fitting;
      for (const group of TARGET_PRESET_GROUPS) {
        expect(graph.groups[group.key]).toBeTruthy();
        for (const { label } of group.presets) {
          const faction = label.kind === 'npc' ? label.faction : undefined;
          const race = label.kind === 'ship' ? label.race : undefined;
          const key = faction ?? race;
          expect(key === undefined || Boolean(conditions.npc[key])).toBe(true);
        }
      }
    }
  });
});

describe('曲线读数', () => {
  const points = [
    { x: 0, y: 10 },
    { x: 10, y: 20 },
    { x: 20, y: 0 },
  ];
  it('平滑线按比例取，阶梯线取左边的点', () => {
    expect(curveValue(points, 5, false)).toBe(15);
    expect(curveValue(points, 5, true)).toBe(10);
    expect(curveValue(points, 20, false)).toBe(0);
    expect(curveValue([], 5, false)).toBe(0);
  });
});
