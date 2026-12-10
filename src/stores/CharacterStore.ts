import { computed, reactive, ref } from 'vue';
import { defineStore } from 'pinia';
import type { CharDataKind } from '@/core/db/db';
import {
  importCharacterData,
  loadCharacterData,
  refreshWaitMs,
  type AssetFilter,
  type CharacterDataMap,
} from '@/core/esi/characterData';
import { isEsiRequestError, type EsiErrorKind } from '@/core/esi/authed';
import { onCharacterRemoved, useTokenStore } from '@/core/sso/TokenStore';

export const KINDS: readonly CharDataKind[] = ['skills', 'blueprints', 'assets', 'jobs', 'planets'];

export interface KindStatus {
  loading: boolean;
  /** 最近一次读取成功的时刻（毫秒） */
  updatedAt?: number;
  /** 最近一次失败的原因；成功后清除 */
  error?: EsiErrorKind;
  retryAfterSeconds?: number;
}

type CharacterEntry = {
  [K in CharDataKind]?: CharacterDataMap[K];
};

export type RefreshResult = 'ok' | 'tooSoon' | EsiErrorKind;

/**
 * 角色数据 store：各工具的档案抽屉用它取“上次更新时间 / 刷新 / 状态（缺 scope、限流中）”。
 * 数据按角色分开存放，互不串；退出角色时丢掉内存里的数据（本机落库数据由 TokenStore 清除）。
 */
export const useCharacterStore = defineStore('CharacterStore', () => {
  const tokens = useTokenStore();
  const data = reactive<Record<number, CharacterEntry>>({});
  const status = reactive<Record<number, Partial<Record<CharDataKind, KindStatus>>>>({});
  const loaded = ref(new Set<number>());

  const statusOf = (characterId: number, kind: CharDataKind): KindStatus => {
    const perCharacter = (status[characterId] ??= {});
    return (perCharacter[kind] ??= { loading: false });
  };

  /** 把某角色已落库的数据读进内存（切换到该角色、页面首次打开时调用） */
  async function load(characterId: number): Promise<void> {
    await Promise.all(
      KINDS.map(async (kind) => {
        const stored = await loadCharacterData(characterId, kind);
        if (stored) {
          (data[characterId] ??= {})[kind] = stored.data as never;
          statusOf(characterId, kind).updatedAt = stored.updatedAt;
        }
      }),
    );
    loaded.value.add(characterId);
  }

  /** 距离下次允许刷新还剩多少毫秒（0 = 现在可以） */
  const waitMs = (characterId: number, kind: CharDataKind, now = Date.now()) =>
    refreshWaitMs(kind, statusOf(characterId, kind).updatedAt, now);

  /** 手动刷新一种数据；两次之间有最小间隔，间隔内直接返回 'tooSoon'（不请求） */
  async function refresh(
    characterId: number,
    kind: CharDataKind,
    options: { assets?: AssetFilter } = {},
  ): Promise<RefreshResult> {
    const state = statusOf(characterId, kind);
    if (state.loading) {
      return 'tooSoon';
    }
    if (waitMs(characterId, kind) > 0) {
      return 'tooSoon';
    }
    state.loading = true;
    try {
      const result = await importCharacterData(characterId, kind, options);
      (data[characterId] ??= {})[kind] = result.data as never;
      state.updatedAt = result.updatedAt;
      state.error = undefined;
      state.retryAfterSeconds = undefined;
      return 'ok';
    } catch (error) {
      if (isEsiRequestError(error)) {
        state.error = error.kind;
        state.retryAfterSeconds = error.retryAfterSeconds;
        return error.kind;
      }
      state.error = 'network';
      return 'network';
    } finally {
      state.loading = false;
    }
  }

  function forget(characterId: number) {
    delete data[characterId];
    delete status[characterId];
    loaded.value.delete(characterId);
  }
  onCharacterRemoved(forget);

  const activeId = computed(() => tokens.activeId);
  const active = computed(() => (activeId.value ? (data[activeId.value] ?? {}) : {}));

  return { data, status, statusOf, activeId, active, load, refresh, waitMs, forget, loaded };
});
