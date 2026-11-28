import { computed, ref, watch } from 'vue';
import { defineStore } from 'pinia';

/**
 * 装配技能配置。
 *
 * - `all0`：不训练任何技能（引擎里传空对象）；
 * - `all5`：全部技能 V；
 * - `custom`：只训练 `custom` 里列出的技能，其余视为 0。
 *
 * 技能列表来自 `public/sde/fitting-index.json` 的分类 16（由 index 脚本生成）。
 * P7/I5 导入角色技能后也写进这里。
 */

export type SkillPreset = 'all0' | 'all5' | 'custom';

const STORAGE_KEY = 'fitting-skills';
let skillIdCache: Promise<number[]> | null = null;

/** 所有技能 typeID（分类 16） */
export const loadSkillIDs = (): Promise<number[]> => {
  if (!skillIdCache) {
    skillIdCache = fetch(`${import.meta.env.BASE_URL}sde/fitting-index.json`)
      .then((response) => {
        if (!response.ok) {
          throw new Error('fitting index missing, run npm run sde:index');
        }
        return response.json() as Promise<{ types: [number, number, number, number, number][] }>;
      })
      .then((data) => data.types.filter((row) => row[1] === 16).map((row) => row[0]))
      .catch((error) => {
        skillIdCache = null;
        throw error;
      });
  }
  return skillIdCache;
};

export const useSkillStore = defineStore('SkillStore', () => {
  const preset = ref<SkillPreset>('all5');
  const custom = ref<Record<number, number>>({});
  const skillIDs = ref<number[]>([]);
  const loading = ref(false);

  const restore = () => {
    if (typeof localStorage === 'undefined') {
      return;
    }
    try {
      const raw = localStorage.getItem(STORAGE_KEY);
      if (!raw) {
        return;
      }
      const parsed = JSON.parse(raw) as { preset?: string; custom?: Record<string, number> };
      if (parsed.preset === 'all0' || parsed.preset === 'all5' || parsed.preset === 'custom') {
        preset.value = parsed.preset;
      }
      if (parsed.custom && typeof parsed.custom === 'object') {
        custom.value = Object.fromEntries(
          Object.entries(parsed.custom)
            .map(([id, level]) => [Number(id), Number(level)] as const)
            .filter(([id, level]) => Number.isFinite(id) && Number.isFinite(level)),
        );
      }
    } catch {
      // 忽略损坏的本地存储
    }
  };

  restore();

  const ensureSkillIDs = async (): Promise<void> => {
    if (skillIDs.value.length > 0) {
      return;
    }
    loading.value = true;
    try {
      skillIDs.value = await loadSkillIDs();
    } finally {
      loading.value = false;
    }
  };

  /** 传给引擎的 `character.skills`：未列出的技能视为 0 */
  const skills = computed<Record<number, number>>(() => {
    if (preset.value === 'all0') {
      return {};
    }
    if (preset.value === 'all5') {
      return Object.fromEntries(skillIDs.value.map((id) => [id, 5]));
    }
    return { ...custom.value };
  });

  const setPreset = (next: SkillPreset) => {
    preset.value = next;
    void ensureSkillIDs();
  };

  const setLevel = (skillID: number, level: number) => {
    const clamped = Math.min(5, Math.max(0, Math.round(level)));
    const next = { ...custom.value };
    if (clamped <= 0) {
      delete next[skillID];
    } else {
      next[skillID] = clamped;
    }
    custom.value = next;
    preset.value = 'custom';
  };

  /** 把 ESI 导入的技能等级合并进自定义配置 */
  const applyEsiSkills = (levels: Record<number, number>) => {
    custom.value = { ...custom.value, ...levels };
    preset.value = 'custom';
  };

  watch(
    [preset, custom],
    () => {
      if (typeof localStorage === 'undefined') {
        return;
      }
      try {
        localStorage.setItem(
          STORAGE_KEY,
          JSON.stringify({ preset: preset.value, custom: custom.value }),
        );
      } catch {
        // 忽略存储错误
      }
    },
    { deep: true },
  );

  return { preset, custom, skillIDs, loading, skills, setPreset, setLevel, setSkills: applyEsiSkills, ensureSkillIDs };
});
