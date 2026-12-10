import 'fake-indexeddb/auto';
import { beforeEach, describe, expect, it } from 'vitest';
import { createPinia, setActivePinia } from 'pinia';
import { db } from '@/core/db/db';
import { useProfileStore } from '@/modules/industry/store/ProfileStore';
import { defaultCharacter } from '@/modules/industry/domain/plan/profiles';
import { profileSkillLevel } from '@/modules/industry/domain/plan/skills';
import { levelResolver } from '@/shared/skillLevels';
import { isOwnCharacter, nextCharacterName, presetCharacter, withEditedSkill } from '../characters';

beforeEach(async () => {
  setActivePinia(createPinia());
  Object.defineProperty(globalThis, 'localStorage', {
    value: { getItem: () => '1', setItem: () => undefined, removeItem: () => undefined },
    configurable: true,
  });
  await db.Profiles.clear();
});

const addTwice = async () => {
  const store = useProfileStore();
  await store.load();
  for (const preset of ['all5', 'all5', 'all0'] as const) {
    const label = preset === 'all5' ? '全 V' : '全 0';
    await store.upsert('character', presetCharacter(preset, label, store.characters));
  }
  const byName = (name: string) => store.characters.find((entry) => entry.name === name)!;
  return { store, byName };
};

describe('采矿里添加的全 V / 全 0 角色', () => {
  it('可以添加多个，自动编号，id 互不相同', async () => {
    const { store } = await addTwice();
    expect(store.characters.map((entry) => entry.name).sort()).toEqual(['All skills V', '全 0', '全 V', '全 V 2'].sort());
    expect(new Set(store.characters.map((entry) => entry.id)).size).toBe(4);
  });

  it('编号补上删掉后空出来的名字', () => {
    expect(nextCharacterName('全 V', ['全 V', '全 V 3'])).toBe('全 V 2');
    expect(nextCharacterName('全 V', ['全 V 2'])).toBe('全 V');
  });

  it('改一个角色的技能不影响其它角色，没改的技能仍按原预设', async () => {
    const { store, byName } = await addTwice();
    await store.upsert('character', withEditedSkill(byName('全 V'), 3386, 2));
    await store.upsert('character', withEditedSkill(byName('全 0'), 3386, 4));

    const edited = byName('全 V');
    for (const level of [levelResolver(edited, {}), (id: number) => profileSkillLevel(edited, id)]) {
      expect(level(3386)).toBe(2);
      expect(level(3410)).toBe(5);
    }
    const zero = byName('全 0');
    for (const level of [levelResolver(zero, {}), (id: number) => profileSkillLevel(zero, id)]) {
      expect(level(3386)).toBe(4);
      expect(level(3410)).toBe(0);
    }
    expect(byName('全 V 2')).toMatchObject({ preset: 'all5', skills: {} });
  });

  it('删除只删这一个，重新加载后仍然如此', async () => {
    const { store, byName } = await addTwice();
    await store.remove('character', byName('全 V').id);
    setActivePinia(createPinia());
    const reloaded = useProfileStore();
    await reloaded.load();
    expect(reloaded.characters.map((entry) => entry.name).sort()).toEqual(['All skills V', '全 0', '全 V 2'].sort());
  });

  it('旧数据没有 base：默认角色和自定义档案的取值不变', () => {
    const custom = { ...defaultCharacter(), id: 'old', preset: 'custom' as const, source: 'manual' as const, skills: { 3386: 3 } };
    expect(levelResolver(custom, {})(3410)).toBe(0);
    expect(profileSkillLevel(custom, 3410)).toBe(5);
    expect(levelResolver(defaultCharacter(), {})(3410)).toBe(5);
  });

  it('默认角色和 ESI 角色不能在这里改或删', () => {
    expect(isOwnCharacter(defaultCharacter())).toBe(false);
    expect(isOwnCharacter({ ...defaultCharacter(), id: 'esi-9', source: 'esi', characterID: 9 })).toBe(false);
    expect(isOwnCharacter(presetCharacter('all0', '全 0', []))).toBe(true);
  });
});
