import { computed, reactive, ref, watch } from 'vue';
import { isEsiRequestError, type EsiErrorKind } from '@/core/esi/authed';
import { DEFAULT_SCOPES } from '@/core/esi/scopes';
import { loadSystemsIndex } from '@/core/sde/industry';
import { useTokenStore } from '@/core/sso/TokenStore';
import {
  BRIDGE_SCOPES,
  findBridges,
  loadBridges,
  mergeBridges,
  parseBridges,
  saveBridges,
  type Bridge,
  type Link,
} from '../domain/bridges';

/** 任何一种语言的星系名（小写）→ ID */
let names: Promise<ReadonlyMap<string, number>> | undefined;
const loadNames = () =>
  (names ??= loadSystemsIndex()
    .then(
      ({ systems }) =>
        new Map(
          systems.flatMap((row) =>
            [row[1], row[2], ...Object.values(row[5] ?? {})]
              .filter(Boolean)
              .map((name) => [name.toLowerCase(), row[0]] as const),
          ),
        ),
    )
    .catch((error: unknown) => {
      names = undefined;
      throw error;
    }));
const loadLookup = async () => {
  const map = await loadNames();
  return (name: string) => map.get(name);
};

/** 自己的跳桥列表和两个开关，改了就存在本机 */
export function useBridges() {
  const settings = reactive(loadBridges());
  const saved = ref(true);
  watch(settings, (value) => (saved.value = saveBridges(value)));

  const add = (more: readonly Bridge[]) => {
    const { rows, added, kept } = mergeBridges(settings.rows, more);
    settings.rows = rows;
    return { added, kept };
  };
  /** 路线能走的 */
  const usable = computed<Link[]>(() =>
    settings.use ? settings.rows.filter((row) => row.access).map(({ a, b }) => [a, b]) : [],
  );

  // ---- 用角色查找 ----
  const tokens = useTokenStore();
  const character = computed(() => {
    const active = tokens.activeCharacter;
    return active && !active.needsLogin ? active : undefined;
  });
  const authorized = computed(
    () =>
      !!character.value &&
      BRIDGE_SCOPES.every((scope) => tokens.hasScope(character.value!.id, scope)),
  );
  const wantedScopes = computed(() =>
    [...new Set([...(character.value?.scopes ?? DEFAULT_SCOPES), ...BRIDGE_SCOPES])].join(' '),
  );
  const searching = ref(false);
  const searchError = ref<EsiErrorKind>();
  /** 找到的并进列表；已经有的不改，保留手动设的权限 */
  const find = async () => {
    searchError.value = undefined;
    if (!character.value || searching.value) return undefined;
    searching.value = true;
    try {
      const found = await findBridges(character.value.id, await loadLookup());
      // 两座各搜到一次
      const { rows } = mergeBridges([], found);
      return add(rows);
    } catch (error) {
      searchError.value = isEsiRequestError(error) ? error.kind : 'network';
      return undefined;
    } finally {
      searching.value = false;
    }
  };

  return {
    settings,
    saved,
    usable,
    add,
    parse: async (text: string, access: boolean) => parseBridges(text, await loadLookup(), access),
    setAccess: (row: Bridge, access: boolean) => (row.access = access),
    remove: (row: Bridge) => (settings.rows = settings.rows.filter((other) => other !== row)),
    character,
    authorized,
    wantedScopes,
    searching,
    searchError,
    find,
  };
}
export type BridgesState = ReturnType<typeof useBridges>;
