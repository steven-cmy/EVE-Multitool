// @vitest-environment jsdom
import { createPinia, setActivePinia } from 'pinia';
import { beforeEach, expect, it, vi } from 'vitest';
import type { CalcRequest } from '@/modules/fitting/domain/engine/client';
import { useFittingStore } from '@/modules/fitting/store/FittingStore';
import { openFitCheck } from '../fitCheck';

const state = vi.hoisted(() => ({ ids: [] as number[], asked: [] as unknown[] }));
const SHIP = 6;
const STRUCTURE = 65;
vi.mock('@/core/sde', async (original) => ({
  ...(await original<object>()),
  loadFittingIndexRows: async () => [
    [626, SHIP, 0, 1],
    [35832, STRUCTURE, 0, 1],
  ],
  getType: async (id: number) => ({ name: { en: `Type ${id}` } }),
  getTypeDogma: async (id: number) => ({ dogmaEffects: [{ effectID: id === 10 ? 42 : 6730 }] }),
}));
vi.mock('@/modules/character', () => ({
  useSkillStore: () => ({
    preset: 'all5',
    get skillIDs() {
      return state.ids;
    },
    get skills() {
      return Object.fromEntries(state.ids.map((id) => [id, 5]));
    },
    // 技能清单要等读到
    ensureSkillIDs: async () => {
      await new Promise((resolve) => setTimeout(resolve));
      state.ids = [3300, 3301];
    },
  }),
}));
vi.mock('@/modules/fitting/domain/engine/client', () => ({
  getEngineClient: () => ({
    init: async () => undefined,
    calculate: async (request: CalcRequest) => {
      state.asked.push(request);
      return {
        stats: {},
        threat: { warpStatus: 0, resistances: {} },
        ...(request.combat && {
          combat: { weapons: [{ kind: 'drone', volley: [0, 30, 10, 0], cycle: 1000, delay: 0 }] },
        }),
      };
    },
  }),
}));

const item = (type_id: number, type: string) => ({
  type_id,
  slot: { type, index: 0 },
  state: 'active',
  quantity: 1,
});
const fitOf = (type_id: number, items: object[] = []) => ({ ship: { type_id }, items }) as never;
beforeEach(() => {
  localStorage.clear();
  state.ids = [];
  state.asked = [];
  setActivePinia(createPinia());
});

it('等技能读到再算；带上伤害、毁电，不带无人机', async () => {
  const tool = await openFitCheck((key) => key);
  const check = await tool.prepare({
    name: '',
    fit: fitOf(626, [item(10, 'high'), item(11, 'medium')]),
  });
  expect(check).toMatchObject({ turrets: true, launchers: false, microwarp: true });
  await check.run([0.5, 0.5, 0, 0], [{ amount: 9, cycle: 1000, count: 2 }]);
  const [request] = state.asked as CalcRequest[];
  expect(request!.skills).toEqual({ 3300: 5, 3301: 5 });
  expect(request!.environment!.damage_profile).toEqual({
    em: 0.5,
    thermal: 0.5,
    kinetic: 0,
    explosive: 0,
  });
  expect(request!.threat).toEqual({ neuts: [{ amount: 9, cycle: 1000, count: 2 }] });
  expect(request!.drones).toBeUndefined();
});

it('已保存的里不列建筑', async () => {
  const library = useFittingStore();
  library.save('Ship', fitOf(626));
  library.save('Citadel', fitOf(35832));
  const tool = await openFitCheck((key) => key);
  expect(tool.saved().map(({ name }) => name)).toEqual(['Ship']);
});

it('四种伤害的占比：舱里的无人机都请求放出', async () => {
  const tool = await openFitCheck((key) => key);
  const check = await tool.prepare({
    name: '',
    fit: fitOf(626, [{ ...item(2446, 'drone_bay'), quantity: 5 }]),
  });
  expect(await check.mix()).toEqual([0, 0.75, 0.25, 0]);
  expect((state.asked as CalcRequest[])[0]!.drones).toEqual([{ typeID: 2446, count: 5 }]);
});
