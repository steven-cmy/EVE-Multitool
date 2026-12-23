import { ref } from 'vue';
import { defineStore } from 'pinia';
import { db } from '@/core/db/db';
import {
  defaultCharacter,
  defaultFacility,
  defaultPrice,
  isProfile,
  migrateLegacyParams,
} from '@/modules/industry/domain/plan/profiles';
import type {
  CharacterProfile,
  FacilityProfile,
  PriceProfile,
  ProfileKind,
} from '@/modules/industry/domain/plan/types';
import { skillLevels, type SkillLevelRow } from '@/core/esi/characterData';

const LEGACY_KEY = 'industry-params';
const MIGRATED_FLAG = 'industry-profiles-migrated';

type ProfileMap = {
  facility: FacilityProfile;
  character: CharacterProfile;
  price: PriceProfile;
};

/**
 * 工业共用档案：设施、角色（技能预设）、价格。只有数据层，界面由各工具的档案抽屉接入。
 * 持久化在 IndexedDB（`Profiles` 表）；首次使用时把旧工业页的 `industry-params` 迁移成档案。
 */
export const useProfileStore = defineStore('ProfileStore', () => {
  const facilities = ref<FacilityProfile[]>([]);
  const characters = ref<CharacterProfile[]>([]);
  const prices = ref<PriceProfile[]>([]);
  const ready = ref(false);

  const list = (kind: ProfileKind) =>
    (kind === 'facility' ? facilities : kind === 'character' ? characters : prices) as unknown as {
      value: ProfileMap[ProfileKind][];
    };

  async function upsert<K extends ProfileKind>(kind: K, input: ProfileMap[K]) {
    // 档案可能来自响应式对象（含 Proxy），IndexedDB 无法克隆 Proxy，先转成纯数据
    const profile = JSON.parse(JSON.stringify(input)) as ProfileMap[K];
    await db.Profiles.put({ id: `${kind}:${profile.id}`, kind, data: profile });
    const target = list(kind);
    const index = target.value.findIndex((entry) => entry.id === profile.id);
    if (index >= 0) target.value[index] = profile;
    else target.value.push(profile);
  }

  async function remove(kind: ProfileKind, id: string) {
    await db.Profiles.delete(`${kind}:${id}`);
    const target = list(kind);
    target.value = target.value.filter((entry) => entry.id !== id);
  }

  async function load() {
    const rows = await db.Profiles.toArray();
    facilities.value = rows.filter((r) => r.kind === 'facility').map((r) => r.data as FacilityProfile);
    characters.value = rows.filter((r) => r.kind === 'character').map((r) => r.data as CharacterProfile);
    prices.value = rows.filter((r) => r.kind === 'price').map((r) => r.data as PriceProfile);

    if (typeof localStorage !== 'undefined' && !localStorage.getItem(MIGRATED_FLAG)) {
      try {
        const raw = localStorage.getItem(LEGACY_KEY);
        if (raw) {
          const migrated = migrateLegacyParams(JSON.parse(raw));
          await upsert('facility', migrated.facility);
          await upsert('character', migrated.character);
          await upsert('price', migrated.price);
        }
        localStorage.setItem(MIGRATED_FLAG, '1');
      } catch {
        // 旧数据损坏就放弃迁移，用默认档案
      }
    }
    if (facilities.value.length === 0) await upsert('facility', defaultFacility());
    if (characters.value.length === 0) await upsert('character', defaultCharacter());
    if (prices.value.length === 0) await upsert('price', defaultPrice());
    ready.value = true;
  }

  /** 用 ESI 读到的技能生成/更新一个角色档案（每个角色一个，id 固定） */
  async function saveFromEsi(characterID: number, name: string, skills: { skills: readonly SkillLevelRow[] }) {
    const existing = characters.value.find((c) => c.id === `esi-${characterID}`);
    const profile: CharacterProfile = {
      ...(existing ?? defaultCharacter()),
      id: `esi-${characterID}`,
      name,
      preset: 'custom',
      skills: skillLevels(skills),
      overrides: existing?.source === 'esi' ? existing.overrides : undefined,
      source: 'esi',
      characterID,
    };
    await upsert('character', profile);
    return profile;
  }

  const exportJson = () =>
    JSON.stringify(
      { version: 1, facilities: facilities.value, characters: characters.value, prices: prices.value },
      null,
      2,
    );

  /** 导入备份：只接受通过最小校验的条目，按 id 覆盖；返回导入条数 */
  async function importJson(text: string): Promise<number> {
    const parsed = JSON.parse(text) as Record<string, unknown>;
    let count = 0;
    const groups: [ProfileKind, string][] = [
      ['facility', 'facilities'],
      ['character', 'characters'],
      ['price', 'prices'],
    ];
    for (const [kind, key] of groups) {
      const items = Array.isArray(parsed[key]) ? (parsed[key] as unknown[]) : [];
      for (const item of items) {
        if (isProfile(kind, item)) {
          await upsert(kind, item as never);
          count++;
        }
      }
    }
    return count;
  }

  return { facilities, characters, prices, ready, load, upsert, remove, saveFromEsi, exportJson, importJson };
});
