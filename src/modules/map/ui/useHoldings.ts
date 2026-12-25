import { computed, reactive, ref, shallowRef } from 'vue';
import { isEsiRequestError, type EsiErrorKind } from '@/core/esi/authed';
import { useTokenStore } from '@/core/sso/TokenStore';
import {
  COMBINE,
  HOLDING_MIN_REFRESH_MS,
  HOLDING_SCOPES,
  HoldingError,
  mergeHoldings,
  scopesToAsk,
  type HoldingKind,
  type HoldingProblem,
  type HoldingResult,
} from '../domain/holdings';
import { loadHolding } from '../domain/holdingsLoad';

export interface HoldingStatus {
  loading: boolean;
  error?: EsiErrorKind | HoldingProblem;
  retryAfterSeconds?: number;
}

/** 登录角色的财产：按角色、按种类读取，多个角色合计，只在需要时读 */
export function useHoldings() {
  const tokens = useTokenStore();
  const results = shallowRef<Record<string, HoldingResult>>({});
  const status = reactive<Record<string, HoldingStatus>>({});
  /** 空数组 = 全部角色 */
  const chosen = ref<number[]>([]);

  const key = (characterId: number, kind: HoldingKind) => `${characterId}:${kind}`;
  const characters = computed(() => tokens.characters.filter((c) => !c.needsLogin));
  const selected = computed(() =>
    chosen.value.length
      ? characters.value.filter((c) => chosen.value.includes(c.id))
      : characters.value,
  );
  const hasScope = (characterId: number, kind: HoldingKind) =>
    HOLDING_SCOPES[kind].every((scope) => tokens.hasScope(characterId, scope));
  /** 这种数据有授权的、已选的角色 */
  const authorized = (kind: HoldingKind) => selected.value.filter((c) => hasScope(c.id, kind));
  /** 选中的角色里缺这种数据授权的 */
  const unauthorized = (kind: HoldingKind) => selected.value.filter((c) => !hasScope(c.id, kind));

  const statusOf = (characterId: number, kind: HoldingKind): HoldingStatus => {
    const id = key(characterId, kind);
    // 新建后要再读一次：赋值表达式给的是原始对象，改它界面不会更新
    if (!status[id]) status[id] = { loading: false };
    return status[id];
  };

  async function refreshOne(characterId: number, kind: HoldingKind, force = false) {
    const state = statusOf(characterId, kind);
    if (state.loading) return;
    const last = results.value[key(characterId, kind)]?.updatedAt;
    if (!force && last && Date.now() - last < HOLDING_MIN_REFRESH_MS[kind]) return;
    state.loading = true;
    try {
      const result = await loadHolding(characterId, kind);
      results.value = { ...results.value, [key(characterId, kind)]: result };
      state.error = undefined;
      state.retryAfterSeconds = undefined;
    } catch (error) {
      state.error =
        error instanceof HoldingError
          ? error.problem
          : isEsiRequestError(error)
            ? error.kind
            : 'network';
      state.retryAfterSeconds = isEsiRequestError(error) ? error.retryAfterSeconds : undefined;
    } finally {
      state.loading = false;
    }
  }

  /** 读选中角色的这种数据；`force` 用于手动刷新（仍不会短于最小间隔之外立刻重复请求同一角色的在途请求） */
  const refresh = async (kind: HoldingKind, force = false) => {
    for (const character of authorized(kind)) await refreshOne(character.id, kind, force);
  };

  /** 选中角色的合计：星系 ID → 总数和各角色的数 */
  const totals = (kind: HoldingKind) =>
    mergeHoldings(
      new Map(authorized(kind).map((c) => [c.id, results.value[key(c.id, kind)]] as const)),
      COMBINE[kind],
    );

  /** 至少有一个角色读到了；没读到时不能当成 0 */
  const ready = (kind: HoldingKind) =>
    authorized(kind).some((c) => !!results.value[key(c.id, kind)]);

  const unplaced = (kind: HoldingKind) =>
    authorized(kind).reduce((sum, c) => sum + (results.value[key(c.id, kind)]?.unplaced ?? 0), 0);
  const updatedAt = (kind: HoldingKind) =>
    Math.max(0, ...authorized(kind).map((c) => results.value[key(c.id, kind)]?.updatedAt ?? 0));

  /** 在角色原有的 scope 上补这种数据要的，别的不一起申请 */
  const wantedScopes = (characterId: number, kind: HoldingKind) =>
    [
      ...new Set([
        ...(tokens.characters.find((c) => c.id === characterId)?.scopes ?? []),
        ...scopesToAsk(kind),
      ]),
    ].join(' ');

  return {
    characters,
    chosen,
    setChosen: (ids: number[]) => (chosen.value = ids),
    selected,
    authorized,
    unauthorized,
    statusOf,
    refresh,
    totals,
    ready,
    unplaced,
    updatedAt,
    wantedScopes,
  };
}
