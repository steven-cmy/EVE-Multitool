import 'fake-indexeddb/auto';
import { beforeEach, describe, expect, it } from 'vitest';
import { createPinia, setActivePinia } from 'pinia';
import { db } from '@/core/db/db';
import { useProfileStore } from '../ProfileStore';

const createStorage = (): Storage => {
  const map = new Map<string, string>();
  return {
    get length() {
      return map.size;
    },
    clear: () => map.clear(),
    getItem: (key: string) => map.get(key) ?? null,
    key: (index: number) => [...map.keys()][index] ?? null,
    removeItem: (key: string) => void map.delete(key),
    setItem: (key: string, value: string) => void map.set(key, String(value)),
  } as Storage;
};

beforeEach(async () => {
  setActivePinia(createPinia());
  // Node 的实验性 localStorage 会盖住 jsdom 的实现，用内存版
  Object.defineProperty(globalThis, 'localStorage', { value: createStorage(), configurable: true });
  await db.Profiles.clear();
});

describe('ProfileStore', () => {
  it('没有任何数据时创建默认档案', async () => {
    const store = useProfileStore();
    await store.load();
    expect(store.facilities).toHaveLength(1);
    expect(store.characters).toHaveLength(1);
    expect(store.prices).toHaveLength(1);
    expect(store.ready).toBe(true);
  });

  it('一次性迁移旧 industry-params，且不会重复迁移', async () => {
    localStorage.setItem('industry-params', JSON.stringify({ structureKind: 'azbel', industrySkill: 3 }));
    const store = useProfileStore();
    await store.load();
    expect(store.facilities.some((f) => f.id === 'migrated-facility' && f.structure === 'azbel')).toBe(true);
    // 旧数据不删（旧页面还在用）
    expect(localStorage.getItem('industry-params')).not.toBeNull();

    await store.remove('facility', 'migrated-facility');
    setActivePinia(createPinia());
    const again = useProfileStore();
    await again.load();
    expect(again.facilities.some((f) => f.id === 'migrated-facility')).toBe(false);
  });

  it('档案持久化：重新加载后还在；删除生效', async () => {
    const store = useProfileStore();
    await store.load();
    await store.upsert('facility', { ...store.facilities[0]!, id: 'mine', name: 'Mine', rigs: [1] });
    setActivePinia(createPinia());
    const reloaded = useProfileStore();
    await reloaded.load();
    expect(reloaded.facilities.map((f) => f.id)).toContain('mine');
    await reloaded.remove('facility', 'mine');
    expect(reloaded.facilities.map((f) => f.id)).not.toContain('mine');
  });

  it('用 ESI 技能生成角色档案，同一角色只有一份', async () => {
    const store = useProfileStore();
    await store.load();
    const skills = { skills: [{ skill_id: 3380, active_skill_level: 4 }, { skill_id: 1, active_skill_level: 0 }] };
    await store.saveFromEsi(9, 'Pilot', skills);
    await store.saveFromEsi(9, 'Pilot', { skills: [{ skill_id: 3380, active_skill_level: 5 }] });
    const mine = store.characters.filter((c) => c.id === 'esi-9');
    expect(mine).toHaveLength(1);
    expect(mine[0]).toMatchObject({ source: 'esi', characterID: 9, skills: { 3380: 5 } });
  });

  it('导出再导入：只收通过校验的条目', async () => {
    const store = useProfileStore();
    await store.load();
    const json = JSON.parse(store.exportJson());
    json.facilities.push({ id: 'bad' });
    json.facilities.push({ ...json.facilities[0], id: 'copy', name: 'Copy' });
    expect(await store.importJson(JSON.stringify(json))).toBe(3 + 1);
    expect(store.facilities.map((f) => f.id)).toContain('copy');
    expect(store.facilities.map((f) => f.id)).not.toContain('bad');
  });
});
