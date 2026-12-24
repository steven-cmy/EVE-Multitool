import { computed, reactive, ref, shallowReactive, shallowRef, type Ref } from 'vue';
import { isEsiRequestError, type EsiErrorKind } from '@/core/esi/authed';
import { DEFAULT_SCOPES, SCOPE_SEARCH_STRUCTURES, SCOPE_STRUCTURES } from '@/core/esi/scopes';
import { useTokenStore } from '@/core/sso/TokenStore';
import type { Universe } from '@/shared/route/universe';
import { placesOf, type MapStructure, type ShipSize, type SystemPlaces } from '../domain/docking';
import { findOwnStructures, loadPublicStructures } from '../domain/structures';

const SCOPES = [SCOPE_SEARCH_STRUCTURES, SCOPE_STRUCTURES];

/** 每个星系里所选的船能停靠或驻留的地方：NPC 空间站、公开建筑，登录后再加角色有权限的建筑 */
export function usePlaces(universe: Ref<Universe | undefined>, size: Ref<ShipSize>) {
  const tokens = useTokenStore();

  // ---- 公开建筑 ----
  const publicState = ref<'idle' | 'loading' | 'ready' | 'failed'>('idle');
  const open = shallowRef<ReadonlyMap<number, MapStructure[]>>(new Map());
  const loadPublic = async () => {
    if (publicState.value === 'loading' || publicState.value === 'ready') return;
    publicState.value = 'loading';
    try {
      const next = new Map<number, MapStructure[]>();
      for (const row of await loadPublicStructures())
        next.set(row.systemID, [...(next.get(row.systemID) ?? []), row]);
      open.value = next;
      publicState.value = 'ready';
    } catch {
      publicState.value = 'failed';
    }
  };

  // ---- 角色有权限的建筑 ----
  const character = computed(() => {
    const active = tokens.activeCharacter;
    return active && !active.needsLogin ? active : undefined;
  });
  const authorized = computed(
    () => !!character.value && SCOPES.every((scope) => tokens.hasScope(character.value!.id, scope)),
  );
  const wantedScopes = computed(() =>
    [...new Set([...(character.value?.scopes ?? DEFAULT_SCOPES), ...SCOPES])].join(' '),
  );
  /** `角色|星系` → 建筑；没有条目表示还没查 */
  const own = shallowReactive(new Map<string, MapStructure[]>());
  const pending = reactive(new Set<string>());
  const error = ref<EsiErrorKind>();
  const keyOf = (systemID: number) => `${character.value?.id}|${systemID}`;

  /** 查一批星系；查过的不再查，遇到错误就停下 */
  const loadOwn = async (systemIDs: readonly number[]) => {
    const id = character.value?.id;
    if (!id || !authorized.value) return;
    error.value = undefined;
    const wanted = systemIDs.filter(
      (system) => !own.has(`${id}|${system}`) && !pending.has(`${id}|${system}`),
    );
    for (const system of wanted) pending.add(`${id}|${system}`);
    // 请求层自己限制同时在途的请求数
    await Promise.all(
      wanted.map(async (system) => {
        const key = `${id}|${system}`;
        try {
          if (!error.value) own.set(key, await findOwnStructures(id, system));
        } catch (reason) {
          error.value = isEsiRequestError(reason) ? reason.kind : 'network';
        } finally {
          pending.delete(key);
        }
      }),
    );
  };

  const structuresIn = (systemID: number): MapStructure[] => {
    const shown = open.value.get(systemID) ?? [];
    const mine = own.get(keyOf(systemID)) ?? [];
    return [...shown, ...mine.filter((row) => !shown.some((other) => other.id === row.id))];
  };
  const stationsIn = (systemID: number) => universe.value?.stations?.get(systemID)?.length ?? 0;
  const placesIn = (systemID: number): SystemPlaces =>
    placesOf(stationsIn(systemID), structuresIn(systemID), size.value);
  /** 只看公开数据：自动路线用它，不会因为后来查到自己的建筑而变 */
  const publicPlacesIn = (systemID: number): SystemPlaces =>
    placesOf(stationsIn(systemID), open.value.get(systemID) ?? [], size.value);

  return {
    publicState,
    loadPublic,
    character,
    authorized,
    wantedScopes,
    error,
    loadOwn,
    isLoaded: (systemID: number) => own.has(keyOf(systemID)),
    isLoading: (systemID: number) => pending.has(keyOf(systemID)),
    placesIn,
    publicPlacesIn,
  };
}
export type Places = ReturnType<typeof usePlaces>;
