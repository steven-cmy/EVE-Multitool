import { computed, ref } from 'vue';
import i18n from '@/core/i18n';
import { defineStore } from 'pinia';
import type { Fit as EsfFit } from '@eveshipfit/dogma-engine';

/**
 * 本地装配库（最多 100 个），只存在 localStorage；不含任何账号信息。
 */

const STORAGE_KEY = 'fitting-saved';
const MAX_FITS = 100;

export interface SavedFit {
  id: string;
  name: string;
  updatedAt: number;
  fit: EsfFit;
}

export const useFittingStore = defineStore('FittingStore', () => {
  const saved = ref<SavedFit[]>([]);
  const activeId = ref<string>();
  const dirty = ref(false);

  const restore = () => {
    if (typeof localStorage === 'undefined') {
      return;
    }
    try {
      const raw = localStorage.getItem(STORAGE_KEY);
      if (!raw) {
        return;
      }
      const parsed = JSON.parse(raw) as SavedFit[];
      if (Array.isArray(parsed)) {
        saved.value = parsed
          .filter((entry) => entry && typeof entry.id === 'string' && entry.fit?.ship?.type_id)
          .slice(0, MAX_FITS);
      }
    } catch {
      // 忽略损坏的本地存储
    }
  };

  restore();

  const persist = () => {
    if (typeof localStorage === 'undefined') {
      return;
    }
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(saved.value.slice(0, MAX_FITS)));
    } catch {
      // 忽略配额错误
    }
  };

  /** `targetId` 是要覆盖的已存装配（当前标签页对应的那条）；没有就新建 */
  const save = (name: string, fit: EsfFit, targetId?: string): SavedFit => {
    const now = Date.now();
    const existing = saved.value.find((entry) => entry.id === targetId);
    const record: SavedFit = {
      id: existing?.id ?? `${now.toString(36)}${Math.random().toString(36).slice(2, 6)}`,
      name: name.trim() || i18n.global.t('fitting.window.newFit'),
      updatedAt: now,
      fit,
    };

    if (existing) {
      saved.value = saved.value.map((entry) => (entry.id === record.id ? record : entry));
    } else {
      saved.value = [record, ...saved.value].slice(0, MAX_FITS);
    }
    activeId.value = record.id;
    dirty.value = false;
    persist();
    return record;
  };

  const load = (id: string): EsfFit | undefined => {
    const record = saved.value.find((entry) => entry.id === id);
    if (!record) {
      return undefined;
    }
    activeId.value = id;
    dirty.value = false;
    return record.fit;
  };

  const remove = (id: string) => {
    saved.value = saved.value.filter((entry) => entry.id !== id);
    if (activeId.value === id) {
      activeId.value = undefined;
    }
    persist();
  };

  const markDirty = () => {
    dirty.value = true;
  };

  const sorted = computed(() =>
    [...saved.value].sort((a, b) => b.updatedAt - a.updatedAt),
  );

  return { saved, sorted, activeId, dirty, save, load, remove, markDirty };
});
