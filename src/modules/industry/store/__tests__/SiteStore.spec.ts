import { beforeEach, describe, expect, it, vi } from 'vitest';

const tokens = vi.hoisted(() => ({ state: undefined as unknown as { activeId: number | null } }));
vi.mock('@/core/sso/TokenStore', async () => {
  const { reactive } = await import('vue');
  tokens.state = reactive({ activeId: null as number | null });
  return { useTokenStore: () => tokens.state };
});
vi.hoisted(() => {
  const map = new Map<string, string>();
  Object.defineProperty(globalThis, 'localStorage', {
    configurable: true,
    value: {
      getItem: (key: string) => map.get(key) ?? null,
      setItem: (key: string, value: string) => void map.set(key, value),
      removeItem: (key: string) => void map.delete(key),
      clear: () => map.clear(),
    },
  });
});

import { createPinia, setActivePinia } from 'pinia';
import { blueprintSetup } from '@/modules/industry/domain/blueprints/setup';
import { reactionSetup } from '@/modules/industry/domain/jobs/reaction/setup';
import { industrySetup } from '@/modules/industry/domain/setup';
import { SITE_KEY, useSiteStore } from '../SiteStore';

const jita = { id: 60003760, name: 'Jita IV - Moon 4', systemId: 30000142, typeId: 52678 };
const azbel = { id: 1_040_000_000_001, name: 'Azbel', systemId: 30002187, typeId: 35826 };
const tatara = { id: 1_040_000_000_002, name: 'Tatara', systemId: 30000186, typeId: 35836 };

beforeEach(() => {
  localStorage.removeItem(SITE_KEY);
  tokens.state.activeId = null;
  Object.assign(industrySetup(), { structure: 'raitaru', systemId: 30002187, taxPercent: 1, rigs: [37146], facilityTypeId: undefined });
  setActivePinia(createPinia());
});

describe('SiteStore', () => {
  it('第一次用时沿用原来的设施设置，图纸类活动跟着制造走', () => {
    const store = useSiteStore();
    expect(store.siteOf('engineering')).toMatchObject({ systemId: 30002187, typeId: 35825 });
    for (const setup of [industrySetup(), blueprintSetup()]) {
      expect(setup).toMatchObject({ structure: 'raitaru', systemId: 30002187, taxPercent: 1, rigs: [37146] });
    }
  });

  it('税和改装件按地点记住，换走再换回来还在', () => {
    const store = useSiteStore();
    store.select('engineering', azbel);
    expect(industrySetup()).toMatchObject({ structure: 'azbel', facilityTypeId: 35826, taxPercent: 0.25, rigs: [] });
    store.setManual(azbel, { taxPercent: 1.5, rigs: [43726, 37166] });
    store.select('engineering', jita);
    expect(industrySetup()).toMatchObject({ structure: 'npc', facilityTypeId: undefined, taxPercent: 0.25, rigs: [] });
    store.select('engineering', azbel);
    expect(industrySetup()).toMatchObject({ taxPercent: 1.5, rigs: [43726, 37166] });
    expect(blueprintSetup()).toMatchObject({ structure: 'azbel', taxPercent: 1.5, rigs: [43726, 37166] });
  });

  it('没有工程加成的建筑也能装工程改装件', () => {
    const store = useSiteStore();
    store.select('engineering', tatara);
    store.setManual(tatara, { rigs: [37166] });
    expect(industrySetup()).toMatchObject({ structure: 'npc', facilityTypeId: 35836, rigs: [37166] });
  });

  it('按角色分开记，刷新后还在', () => {
    const store = useSiteStore();
    store.select('engineering', azbel);
    tokens.state.activeId = 7;
    expect(store.siteOf('engineering').typeId).toBe(35825);
    store.select('engineering', jita);
    expect(industrySetup().systemId).toBe(30000142);
    tokens.state.activeId = null;
    expect(industrySetup()).toMatchObject({ systemId: 30002187, structure: 'azbel' });

    setActivePinia(createPinia());
    expect(useSiteStore().siteOf('engineering')).toMatchObject(azbel);
    tokens.state.activeId = 7;
    expect(useSiteStore().siteOf('engineering')).toMatchObject(jita);
  });

  it('反应单独选，只接受精炼厂', () => {
    const store = useSiteStore();
    store.select('reaction', azbel);
    expect(store.siteOf('reaction').id).toBeUndefined();
    store.select('reaction', tatara);
    expect(reactionSetup()).toMatchObject({ structure: 'tatara', systemId: 30000186 });
    expect(industrySetup().systemId).toBe(30002187);
  });
});
