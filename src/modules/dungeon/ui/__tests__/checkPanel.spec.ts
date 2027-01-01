// @vitest-environment jsdom
import { flushPromises, mount } from '@vue/test-utils';
import { createPinia } from 'pinia';
import { computed, defineComponent, h, provide, shallowRef } from 'vue';
import { createI18n } from 'vue-i18n';
import { createMemoryHistory, createRouter } from 'vue-router';
import { beforeEach, expect, it, vi } from 'vitest';
import core from '@/core/i18n/en-US.json';
import fitting from '@/modules/fitting/i18n/en-US.json';
import { buildRooms } from '../../domain/data';
import { roomsFile } from '../../domain/__tests__/fixture';
import { npcsFile, spawnsFile } from '../../domain/__tests__/rats';
import { buildPlan } from '../../domain/spawns';
import en from '../../i18n/en-US.json';
import { helpOf } from './help';
import CheckPanel from '../CheckPanel.vue';
import { FIT_MIX, type FitMix } from '../fitMix';
import TotalLine from '../TotalLine.vue';
import { RATS, type RatData } from '../useRatText';

const engine = vi.hoisted(() => ({
  repair: 1000,
  runs: [] as unknown[][],
  sent: [] as unknown[],
  loads: 0,
  full: false,
}));
const flat = { em: 1, thermal: 1, kinetic: 1, explosive: 1 };
const rate = (hp: number) => ({ hp, ehp: hp });
vi.mock('@/modules/fitting', () => ({
  loadFitCheck: async () => {
    engine.loads++;
    const saved = [
      { savedID: 'a', name: 'Tank', fit: {} },
      { savedID: 'b', name: 'Paper', fit: {} },
    ];
    return {
      applySiteProfile: (profile: unknown) => {
        if (engine.full) throw new Error('quota');
        engine.sent.push(profile);
      },
      openFitCheck: async () => ({
        saved: () => saved,
        skills: () => 'All V',
        read: async (text: string) => {
          if (text === 'bad') throw new Error('Unknown ship');
          return { name: 'From text', fit: {}, skipped: ['Mystery Module'] };
        },
        prepare: async ({ name }: { name: string }) => ({
          ship: { typeID: 626, name: { en: `${name} ship` } },
          turrets: false,
          launchers: false,
          microwarp: false,
          mix: async () => (name === 'Paper' ? undefined : [0.25, 0.75, 0, 0]),
          run: async (...args: unknown[]) => {
            engine.runs.push(args);
            return {
              stats: {
                shieldHp: 1000,
                armorHp: 1000,
                hullHp: 1000,
                resonance: { shield: flat, armor: flat, hull: flat },
                repairs: {
                  shield: rate(0),
                  armor: rate(name === 'Paper' ? 1 : engine.repair),
                  hull: rate(0),
                  passiveShield: rate(0),
                },
                capacitor: { stable: 40, depletesIn: -1 },
              },
              threat: { warpStatus: 0, resistances: {} },
            };
          },
        }),
      }),
    };
  },
}));

const mounted = async (dungeonID = 101, index: number | undefined = 1) => {
  const rooms = buildRooms(roomsFile(), 101)!;
  const npcs = npcsFile();
  const data: RatData = {
    plan: buildPlan(spawnsFile(), npcs, rooms, dungeonID),
    names: npcs.names,
    rooms: dungeonID === 101 ? rooms : [],
  };
  if (dungeonID !== 101) data.plan.groups = [];
  const stub = { template: '<div />' };
  const router = createRouter({
    history: createMemoryHistory(),
    routes: [
      { path: '/', component: stub },
      { path: '/fitting', name: 'fitting', component: stub },
      { path: '/type/:typeid', name: 'types-showinfo', component: stub },
    ],
  });
  const i18n = createI18n({
    legacy: false,
    locale: 'en-US',
    missingWarn: false,
    fallbackWarn: false,
    messages: { 'en-US': { ...core, ...en, ...fitting } },
  });
  const Host = defineComponent(() => {
    provide(
      RATS,
      computed(() => shallowRef(data).value),
    );
    provide(FIT_MIX, shallowRef<FitMix>());
    return () => [
      h(CheckPanel, { site: { en: 'Den' }, index, spawnsFailed: false }),
      h(TotalLine, { groups: data.plan.groups, title: 'All', explain: true, 'data-test': 'all' }),
    ];
  });
  const wrapper = mount(Host, { global: { plugins: [createPinia(), router, i18n] } });
  await flushPromises();
  const select = async (test: string, value: string) => {
    wrapper
      .findAllComponents({ name: 'Select' })
      .find((one) => one.attributes('data-test') === test)!
      .vm.$emit('update:value', value);
    await flushPromises();
  };
  const rows = () =>
    wrapper
      .findAll('[data-test="check-row"]')
      .map((row) => [row.get('strong').text(), row.get('[data-test="check-verdict"]').text()]);
  return { wrapper, router, select, rows };
};
beforeEach(() => {
  localStorage.clear();
  Object.assign(engine, { repair: 1000, runs: [], sent: [], loads: 0, full: false });
});

it('没选装配时说明要选；选了以后逐波写结论，记住选的', async () => {
  const { wrapper, rows, select } = await mounted();
  expect(wrapper.get('[data-test="check-empty"]').text()).toContain('Choose a fit');
  expect(wrapper.text()).toContain('Calculated as an upper limit');
  expect(wrapper.text()).not.toContain('This is an upper limit');
  await select('check-fit', 'a');
  expect(wrapper.get('[data-test="check-ship"]').text()).toContain('Tank ship');
  expect(await helpOf(wrapper.get('[data-test="check-ship"]'))).toContain('Skills: All V');
  const [first, second] = rows();
  expect(first![1]).toBe('Holds');
  expect(first![0]).toContain('On arrival');
  expect(second).toEqual(['Wave 1', 'Holds']);
  expect(wrapper.get('[data-test="check-most"]').text()).toContain('all waves stacked');
  wrapper.unmount();
  const again = await mounted();
  expect(again.wrapper.get('[data-test="check-ship"]').text()).toContain('Tank ship');
});

it('扛不住的写红的和多少秒会爆，叠不了的说清楚；一样的伤害只算一次', async () => {
  const { wrapper, rows, select } = await mounted();
  await select('check-fit', 'b');
  expect(rows().map(([, verdict]) => verdict)).toEqual(['Does not hold', 'Does not hold']);
  expect(wrapper.get('[data-test="check-repair"]').text()).toMatch(/destroyed after/);
  expect(wrapper.get('[data-test="check-most"]').text()).toContain('Cannot hold even the first');
  const keys = engine.runs.map((run) => JSON.stringify(run));
  expect(new Set(keys).size).toBe(keys.length);
});

it('换成整间叠加、自选；自选先勾上最早的两份', async () => {
  const { wrapper, rows, select } = await mounted();
  await select('check-fit', 'a');
  await select('check-mode', 'all');
  expect(rows().map(([title]) => title)).toEqual(['Whole room at once']);
  expect(wrapper.find('[data-test="check-delay"]').exists()).toBe(true);
  await select('check-mode', 'pick');
  expect(wrapper.findAll('.n-checkbox--checked')).toHaveLength(2);
  expect(rows()).toHaveLength(1);
});

it('粘贴装配：读不出写原因，读出来写跳过了什么', async () => {
  const { wrapper } = await mounted();
  await wrapper.get('[data-test="check-paste"]').trigger('click');
  await wrapper.get('textarea').setValue('bad');
  await wrapper.get('form').trigger('submit');
  await flushPromises();
  expect(wrapper.get('form [role="alert"]').text()).toBe('Unknown ship');
  await wrapper.get('textarea').setValue('[Rifter, x]');
  await wrapper.get('form').trigger('submit');
  await flushPromises();
  expect(wrapper.find('form').exists()).toBe(false);
  expect(wrapper.text()).toContain('Mystery Module');
  expect(wrapper.get('[data-test="check-ship"]').text()).toContain('From text ship');
});

it('送到装配工具：带上副本、第几间、第几波和占比；存不下时说明', async () => {
  const { wrapper, router, select } = await mounted();
  await select('check-fit', 'a');
  engine.full = true;
  await wrapper.findAll('[data-test="check-send"]')[1]!.trigger('click');
  expect(wrapper.text()).toContain('was not saved');
  engine.full = false;
  await wrapper.findAll('[data-test="check-send"]')[1]!.trigger('click');
  await flushPromises();
  expect(engine.sent).toEqual([{ site: { en: 'Den' }, room: 2, waves: [1], damage: [1, 0, 0, 0] }]);
  expect(router.currentRoute.value.name).toBe('fitting');
});

it('正在看的这一间不能检查时，说明下面是别的房间', async () => {
  const { wrapper, rows, select } = await mounted(101, 2);
  await select('check-fit', 'a');
  expect(wrapper.get('[data-test="check-elsewhere"]').text()).toContain('Room 3');
  expect(rows()).toHaveLength(2);
});

it('不能检查的写明原因', async () => {
  const { wrapper } = await mounted(102, undefined);
  expect(wrapper.get('[data-test="check-unknown"]').text()).toContain('not possible');
  expect(wrapper.find('[data-test="check-fit"]').exists()).toBe(false);
});

it('算过装配以后小计写 ISK/EHP，说明里写装配和伤害占比；没有武器的还是 ISK/HP', async () => {
  const { wrapper, select } = await mounted();
  const line = () => wrapper.get('[data-test="all"]');
  expect(line().html()).toContain('data-cur="ISK/HP"');
  await select('check-fit', 'a');
  expect(line().html()).toContain('data-cur="ISK/EHP"');
  const help = await helpOf(line());
  expect(help).toContain('“Tank”');
  expect(help).toMatch(/25% \/ .*75%/);
  await select('check-fit', 'b');
  expect(line().html()).toContain('data-cur="ISK/HP"');
});
