// @vitest-environment jsdom
import { flushPromises, shallowMount } from '@vue/test-utils';
import { createPinia } from 'pinia';
import { expect, it, vi } from 'vitest';
import { createI18n } from 'vue-i18n';
import type { Universe } from '@/shared/route/universe';
import { resolveEntityNames } from '@/core/esi/entityNames';
import type { Sovereignty } from '../../domain/activity';
import SystemPanel from '../SystemPanel.vue';

vi.mock('@/core/esi/entityNames', () => ({
  getCachedEntityName: (id: number) => ({ 500007: 'Ammatar Mandate', 99: 'Some Alliance' })[id],
  resolveEntityNames: vi.fn(async () => new Map()),
}));

const universe = {
  systems: new Map([
    [
      30000001,
      {
        id: 30000001,
        name: '塔努',
        regionID: 1,
        constellationID: 1,
        security: 0.5,
        factionID: 500007,
      },
    ],
  ]),
  constellations: new Map(),
  regions: new Map(),
  factions: new Map([[500007, '艾玛达共和国']]),
} as unknown as Universe;

const mountPanel = async (sovereignty: Map<number, Sovereignty>, more: object = {}) => {
  const wrapper = shallowMount(SystemPanel, {
    props: {
      universe,
      graph: new Map(),
      systemId: 30000001,
      lang: 'zh-CN',
      sovereignty,
      ...more,
    } as never,
    global: {
      plugins: [
        createPinia(),
        createI18n({
          legacy: false,
          locale: 'zh-CN',
          missingWarn: false,
          fallbackWarn: false,
          messages: {},
        }),
      ],
      stubs: { 'router-link': { template: '<a><slot /></a>' } },
    },
  });
  await flushPromises();
  return wrapper;
};

it('主权里的 NPC 势力用界面语言的名字，也不去问 ESI；玩家联盟用原名', async () => {
  const npc = await mountPanel(new Map());
  expect(npc.text()).toContain('艾玛达共和国');
  expect(npc.text()).not.toContain('Ammatar Mandate');
  expect(resolveEntityNames).not.toHaveBeenCalled();

  const player = await mountPanel(new Map([[30000001, { allianceID: 99 } as Sovereignty]]));
  expect(player.text()).toContain('Some Alliance');
});

it('全写时列出空间站数和有的服务；选了某一组时不写', async () => {
  const stations = new Map([[30000001, [60000001, 60000002]]]);
  const services = new Map([[30000001, [2, 0, 0, 0, 1, 0, 0, 0]]]);
  const panel = await mountPanel(new Map(), { universe: { ...universe, stations, services } });
  expect(panel.get('[data-test="station-count"]').text()).toContain('2');
  const listed = panel.findAll('[data-test="services"] li').map((row) => row.text());
  expect(listed).toEqual(['map.variant.services.cloneBay × 2', 'map.variant.services.repair × 1']);
  await panel.setProps({ mode: 'ore' } as never);
  expect(panel.find('[data-test="station-count"]').exists()).toBe(false);
});
