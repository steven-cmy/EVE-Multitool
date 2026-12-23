// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { flushPromises, mount } from '@vue/test-utils';
import { computed, defineComponent, ref } from 'vue';
import type { Fit, FitItem } from '@eveshipfit/dogma-engine';
import { setModule, type RackKind } from '@/modules/fitting/domain/model';
import type { BayStack } from '@/modules/fitting/domain/bayDrag';
import { dragHint } from '../dragState';
import { useBayDrag, type BayDragDeps } from '../useBayDrag';

const MODULE = 1;
const BLOCKED = 2;
const AMMO = 3;
const GUN = 4;
const DRONE = 5;
const IMPLANT = 6;

const sde = vi.hoisted(() => ({ fail: false }));
vi.mock('@/core/sde', async (original) => ({
  ...(await original<typeof import('@/core/sde')>()),
  loadFittingIndexRows: async () => [[6, 20, 300]],
  getTypeDogma: async () => ({
    dogmaAttributes: [{ attributeID: 331, value: 6 }],
    dogmaEffects: [],
  }),
  getType: async (id: number) => (id === 4 ? { capacity: 10 } : { volume: 0.1 }),
}));

const cargo = (type_id: number, quantity = 1): FitItem => ({
  type_id,
  slot: { type: 'cargo' },
  quantity,
  state: 'offline',
});
const gun: FitItem = { type_id: GUN, slot: { type: 'high', index: 0 }, state: 'active' };

let fit = ref<Fit>({ ship: { type_id: 587 }, items: [] });
let past: Fit[] = [];
const flash = vi.fn();
let structure = false;

const setup = (items: FitItem[]) => {
  fit = ref<Fit>({ ship: { type_id: 587 }, items });
  past = [];
  const categories = new Map([
    [MODULE, 7],
    [BLOCKED, 7],
    [AMMO, 8],
    [GUN, 7],
    [DRONE, 18],
    [IMPLANT, 20],
  ]);
  const deps = {
    fit,
    selected: ref([]),
    indexByType: ref(new Map([...categories].map(([id, category]) => [id, [id, category, 0]]))),
    isStructure: computed(() => structure),
    core: computed(() => undefined),
    isCore: () => false,
    counts: ref({ high: 2, medium: 1, low: 0, rig: 0, subsystem: 0, service: 0 }),
    rackTitles: ref({ high: 'H', medium: 'M', low: 'L', rig: 'R', subsystem: 'S', service: 'V' }),
    typeName: String,
    violationText: () => 'blocked',
    flash,
    i18n: { t: (key: string) => key.split('.').pop()! },
    slotKindOf: async (id: number): Promise<RackKind | undefined> => {
      if (sde.fail) {
        throw new Error('offline');
      }
      return id === DRONE ? undefined : 'high';
    },
    moduleCandidate: async (base: Fit, kind: RackKind, index: number, typeID: number) => ({
      candidate: setModule(base, kind, index, typeID),
      blocked: typeID === BLOCKED ? {} : undefined,
    }),
    chargeUsers: async () => new Set([GUN]),
    updateFit: (mutate: (current: Fit) => Fit) => {
      past.push(fit.value);
      fit.value = mutate(fit.value);
    },
    undoFit: () => {
      fit.value = past.pop()!;
    },
    bayStep: (apply: () => void) => apply(),
  } as unknown as BayDragDeps;
  let api!: ReturnType<typeof useBayDrag>;
  const wrapper = mount(
    defineComponent({
      setup() {
        api = useBayDrag(deps);
        return {};
      },
      template: `
        <div data-fit-area id="area"><i data-slot-kind="high" data-slot-index="0" id="slot0"></i></div>
        <div data-bay="cargo" id="cargo"></div><div data-bay="drones" id="drones"></div>
        <div data-bay="implants" id="implants"></div><p id="page"></p>`,
    }),
    { attachTo: document.body },
  );
  return { api, wrapper };
};

const dragTo = async (
  api: ReturnType<typeof useBayDrag>,
  stack: BayStack,
  id: string,
  release = true,
) => {
  api.startBayDrag(new Event('dragstart') as DragEvent, stack);
  const over = new Event('dragover', { bubbles: true, cancelable: true });
  const element = document.getElementById(id)!;
  element.dispatchEvent(over);
  await flushPromises();
  const hint = dragHint.value;
  if (release) {
    element.dispatchEvent(new Event('drop', { bubbles: true, cancelable: true }));
    await flushPromises();
  }
  return { hint, over };
};

const summary = () =>
  fit.value.items
    .map((i) => `${i.slot.type}:${i.type_id}x${i.quantity ?? 1}${i.charge ? `+${i.charge.type_id}` : ''}`)
    .sort();

beforeEach(() => {
  structure = false;
  sde.fail = false;
  flash.mockClear();
});
afterEach(() => {
  document.dispatchEvent(new Event('dragend'));
  document.body.innerHTML = '';
});

describe('useBayDrag', () => {
  it('圆环里先装上，只用掉一件', async () => {
    const { api } = setup([cargo(MODULE, 3)]);
    const { hint } = await dragTo(api, { bay: 'cargo', typeID: MODULE }, 'area');
    expect(hint).toEqual({ text: 'fit', tone: 'ok' });
    expect(summary()).toEqual(['cargo:1x2', 'high:1x1']);
  });

  it('落在已有装备的槽位上：换下来的回货柜', async () => {
    const { api } = setup([gun, cargo(MODULE)]);
    await dragTo(api, { bay: 'cargo', typeID: MODULE }, 'slot0');
    expect(summary()).toEqual(['cargo:4x1', 'high:1x1']);
  });

  it('装不上就整叠删掉，可以撤销', async () => {
    const { api } = setup([cargo(BLOCKED, 3)]);
    const { hint } = await dragTo(api, { bay: 'cargo', typeID: BLOCKED }, 'area');
    expect(hint?.tone).toBe('remove');
    expect(summary()).toEqual([]);
    expect(api.removedNotice.value).toBe('removed');
    api.undoRemoved();
    expect(summary()).toEqual(['cargo:2x3']);
    expect(api.removedNotice.value).toBeUndefined();
  });

  it('删除后装配又改了，就不再提供撤销', async () => {
    const { api } = setup([cargo(MODULE)]);
    await dragTo(api, { bay: 'cargo', typeID: MODULE }, 'page');
    fit.value = { ...fit.value, items: [cargo(AMMO)] };
    expect(api.removedNotice.value).toBeUndefined();
  });

  it('上弹只用掉需要的发数；已经装着同一种时不删备用弹药', async () => {
    const { api } = setup([gun, cargo(AMMO, 500)]);
    await dragTo(api, { bay: 'cargo', typeID: AMMO }, 'area');
    expect(summary()).toEqual(['cargo:3x400', 'high:4x1+3']);
    await dragTo(api, { bay: 'cargo', typeID: AMMO }, 'area');
    expect(summary()).toEqual(['cargo:3x400', 'high:4x1+3']);
  });

  it('没有能用的装备时，弹药删掉', async () => {
    const { api } = setup([cargo(AMMO, 500)]);
    await dragTo(api, { bay: 'cargo', typeID: AMMO }, 'area');
    expect(summary()).toEqual([]);
  });

  it('各舱互相移动；放不了的留在原处', async () => {
    const { api } = setup([cargo(DRONE, 5), cargo(MODULE)]);
    await dragTo(api, { bay: 'cargo', typeID: DRONE }, 'drones');
    expect(summary()).toEqual(['cargo:1x1', 'drone_bay:5x5']);
    await dragTo(api, { bay: 'cargo', typeID: MODULE }, 'drones');
    expect(flash).toHaveBeenCalledWith('cannotHold');
    await dragTo(api, { bay: 'drones', typeID: DRONE, key: '5' }, 'cargo');
    expect(summary()).toEqual(['cargo:1x1', 'cargo:5x5']);
  });

  it('突变无人机不能放进货柜', async () => {
    const mutated = {
      type_id: DRONE,
      slot: { type: 'drone_bay' },
      quantity: 1,
      state: 'online',
      mutation: { base: 1, mutaplasmid: 2, attributes: { 64: 2 } },
    } as unknown as FitItem;
    const { api } = setup([mutated]);
    await dragTo(api, { bay: 'drones', typeID: DRONE, key: '5:1:64=2' }, 'cargo');
    expect(fit.value.items).toEqual([mutated]);
  });

  it('脑插拖到脑插栏或圆环是激活，只在一处', async () => {
    for (const target of ['implants', 'area']) {
      const { api, wrapper } = setup([cargo(IMPLANT)]);
      await dragTo(api, { bay: 'cargo', typeID: IMPLANT }, target);
      expect(summary()).toEqual(['implant:6x1']);
      wrapper.unmount();
    }
  });

  it('放回原处、按 Esc 都不改', async () => {
    const { api } = setup([cargo(MODULE)]);
    await dragTo(api, { bay: 'cargo', typeID: MODULE }, 'cargo');
    await dragTo(api, { bay: 'cargo', typeID: MODULE }, 'page', false);
    document.dispatchEvent(new Event('dragend'));
    expect(dragHint.value).toBeUndefined();
    document.getElementById('page')!.dispatchEvent(new Event('drop', { bubbles: true }));
    await flushPromises();
    expect(summary()).toEqual(['cargo:1x1']);
  });

  it('数据读不到时不删除', async () => {
    sde.fail = true;
    const { api } = setup([cargo(MODULE)]);
    await dragTo(api, { bay: 'cargo', typeID: MODULE }, 'area');
    expect(summary()).toEqual(['cargo:1x1']);
    expect(flash).toHaveBeenCalledWith('failed');
  });

  it('建筑没有普通货柜，舰载机不能拖进去', async () => {
    structure = true;
    const { api } = setup([
      { type_id: 9, slot: { type: 'fighter_bay' }, quantity: 6, state: 'offline' },
    ]);
    await dragTo(api, { bay: 'fighters', typeID: 9 }, 'cargo');
    expect(summary()).toEqual(['fighter_bay:9x6']);
  });
});
