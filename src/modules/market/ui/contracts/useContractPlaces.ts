import { computed, ref, shallowRef } from 'vue';
import { useI18n } from 'vue-i18n';
import { getCachedStructureName, isStructureId, resolveStructureName } from '@/core/esi/names';
import { loadStationNames, stationName } from '@/core/sde/npcNames';
import { SCOPE_STRUCTURES } from '@/core/esi/scopes';
import { listRegions, pickLocale } from '@/core/sde';
import { getSystemRow, systemRowName } from '@/core/sde/industry';
import { useLanguageStore } from '@/core/settings/LanguageStore';
import { useTokenStore } from '@/core/sso/TokenStore';
import { formatSecurity, secColor } from '../orderFormat';

interface Place {
  locationId: number;
  systemId: number;
  regionId: number;
}

export interface ContractPlace {
  label: string;
  locationId: number;
  systemId?: number;
  security?: string;
  color?: string;
}

/**
 * 合同地点的显示：空间站名、公开建筑名（后端随合同给）、星系安全等级。
 * 没有公开名字的玩家建筑写成「玩家建筑 · 星系」，连星系都不知道就写星域。
 */
export function useContractPlaces() {
  const i18n = useI18n();
  const tokens = useTokenStore();
  const langStore = useLanguageStore();
  const lang = computed(() => langStore.getShortLocale() ?? 'en');

  const systems = shallowRef<Map<number, { name: string; security: number }>>(new Map());
  const regions = shallowRef<Map<number, string>>(new Map());
  const publicNames = shallowRef<Record<string, string>>({});
  /** 名字缓存不是响应式的，查到新名字时加一 */
  const version = ref(0);

  const reader = computed(() => {
    const character = tokens.activeCharacter;
    return character && !character.needsLogin && character.scopes.includes(SCOPE_STRUCTURES)
      ? character.id
      : undefined;
  });

  /**
   * `own`：公开列表里没有的建筑，再用当前角色的权限查（每个建筑一次请求，只给单份合同的详情用）。
   */
  const load = async (places: Place[], names: Record<string, string>, own = false) => {
    publicNames.value = names;
    const systemIds = [...new Set(places.map((place) => place.systemId).filter((id) => id > 0))];
    const [rows, regionList] = await Promise.all([
      Promise.all(systemIds.map((id) => getSystemRow(id).catch(() => undefined))),
      listRegions().catch(() => []),
    ]);
    systems.value = new Map(
      rows
        .filter((row) => row !== undefined)
        .map((row) => [row[0], { name: systemRowName(row, lang.value), security: row[4] }]),
    );
    regions.value = new Map(
      regionList.map((region) => [region.regionID, pickLocale(region.name, lang.value)]),
    );
    const ids = [...new Set(places.map((place) => place.locationId))];
    const character = reader.value;
    await Promise.all([
      loadStationNames(ids).catch(() => undefined),
      ...(own && character !== undefined
        ? ids
            .filter((id) => isStructureId(id) && !names[id])
            .map((id) => resolveStructureName(character, id).catch(() => undefined))
        : []),
    ]);
    version.value += 1;
  };

  const placeOf = (place: Place): ContractPlace => {
    void version.value;
    const system = systems.value.get(place.systemId);
    const name = isStructureId(place.locationId)
      ? ((reader.value === undefined
          ? undefined
          : getCachedStructureName(reader.value, place.locationId)) ??
        publicNames.value[place.locationId])
      : stationName(place.locationId, lang.value);
    const area = system?.name ?? regions.value.get(place.regionId) ?? String(place.regionId);
    return {
      locationId: place.locationId,
      systemId: place.systemId || undefined,
      label:
        name ??
        (isStructureId(place.locationId)
          ? i18n.t('market.orderList.structureIn', { system: area })
          : area),
      security: system && formatSecurity(system.security),
      color: system && secColor(system.security),
    };
  };

  return { load, placeOf };
}
