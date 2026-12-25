import { computed, ref, watch, type Ref } from 'vue';
import { useRoute } from 'vue-router';
import { searchSystems } from '@/core/industry';
import { getIndustryStations, getStructureInfo } from '@/core/esi/industryFacilities';
import { isStructureId } from '@/core/esi/names';
import { loadStationNames, stationName } from '@/core/sde/npcNames';
import { useLanguageStore } from '@/core/settings/LanguageStore';
import { SCOPE_ASSETS, SCOPE_STRUCTURES } from '@/core/esi/scopes';
import { useTokenStore } from '@/core/sso/TokenStore';
import { useCharacterStore } from '@/modules/character';
import { hangarLocations, siteSupports, type ProductionSite, type SiteFamily } from '@/modules/industry/domain/site';

/** 一次搜索最多看几个星系，避免列表过长 */
const SEARCH_SYSTEMS = 6;

/**
 * 能选的生产地点：角色有机库物品或正在跑任务的空间站和建筑，加上按星系搜到的 NPC 空间站。
 * 玩家建筑只能从角色自己的数据里知道 ID，再用“读建筑信息”的授权查名称、星系和类型。
 */
export function useSiteOptions(family: Ref<SiteFamily>) {
  const route = useRoute();
  const language = useLanguageStore();
  const lang = computed(() => language.getShortLocale() ?? 'en');
  const tokens = useTokenStore();
  const characters = useCharacterStore();
  const character = computed(() => tokens.activeCharacter);
  const has = (scope: string) => character.value?.scopes.includes(scope) ?? false;
  const data = computed(() => (character.value ? characters.data[character.value.id] : undefined));

  const mine = ref<ProductionSite[]>([]);
  /** 查不到信息的建筑数（没有停靠权限或已经不在） */
  const hidden = ref(0);
  const loading = ref(false);
  const failed = ref(false);
  const locationIds = computed(() => {
    const counts = hangarLocations(data.value?.assets ?? []);
    for (const job of data.value?.jobs ?? []) counts.set(job.facility_id, counts.get(job.facility_id) ?? 0);
    return [...counts].sort((a, b) => b[1] - a[1]).map(([id]) => id);
  });

  const toSites = async (ids: readonly number[]): Promise<ProductionSite[]> => {
    const [stations] = await Promise.all([getIndustryStations(), loadStationNames(ids)]);
    return ids.flatMap((id) => {
      const station = stations.get(id);
      return station ? [{ id, name: stationName(id, lang.value), systemId: station.systemId, typeId: station.typeId }] : [];
    });
  };

  let run = 0;
  watch(
    () => [character.value?.id, locationIds.value.join(), has(SCOPE_STRUCTURES), family.value, lang.value] as const,
    async ([who, , canRead]) => {
      const token = ++run;
      const ids = locationIds.value;
      mine.value = [];
      hidden.value = 0;
      failed.value = false;
      if (!who || ids.length === 0) return;
      loading.value = true;
      try {
        const structures = canRead ? ids.filter(isStructureId) : [];
        const [stations, infos] = await Promise.all([
          family.value === 'reaction' ? [] : toSites(ids.filter((id) => !isStructureId(id))),
          Promise.all(structures.map((id) => getStructureInfo(who, id))),
        ]);
        if (token !== run) return;
        const found = new Map<number, ProductionSite>([...stations, ...infos.flatMap((info) => info ?? [])].map((site) => [site.id!, site]));
        mine.value = ids.flatMap((id) => found.get(id) ?? []).filter((site) => siteSupports(family.value, site));
        hidden.value = infos.filter((info) => !info).length;
      } catch (error) {
        console.warn('Production site lookup failed:', (error as Error)?.message);
        if (token === run) failed.value = true;
      } finally {
        if (token === run) loading.value = false;
      }
    },
    { immediate: true },
  );

  // ---- 搜索 NPC 空间站：输入的开头当作星系名，其余的词再筛站名 ----
  const found = ref<ProductionSite[]>([]);
  const searching = ref(false);
  let searchRun = 0;
  const search = async (query: string) => {
    const token = ++searchRun;
    const words = query.trim().split(/\s+/).filter(Boolean);
    if (words.length === 0 || family.value === 'reaction') {
      found.value = [];
      return;
    }
    searching.value = true;
    try {
      for (let count = words.length; count > 0; count -= 1) {
        const systems = await searchSystems(words.slice(0, count).join(' '), SEARCH_SYSTEMS);
        if (systems.length === 0) continue;
        const wanted = new Set(systems.map((row) => row[0]));
        const stations = [...(await getIndustryStations()).values()].filter((station) => wanted.has(station.systemId));
        const rest = words.slice(count).filter((word) => /[\p{L}\p{N}]/u.test(word)).map((word) => word.toLowerCase());
        const sites = (await toSites(stations.map((station) => station.id)))
          .filter((site) => rest.every((word) => site.name?.toLowerCase().includes(word)))
          .sort((a, b) => (a.name ?? '').localeCompare(b.name ?? '', undefined, { numeric: true }));
        if (token === searchRun) found.value = sites;
        return;
      }
      if (token === searchRun) found.value = [];
    } catch (error) {
      console.warn('Station search failed:', (error as Error)?.message);
      if (token === searchRun) found.value = [];
    } finally {
      if (token === searchRun) searching.value = false;
    }
  };

  const grant = (scope: string) => ({
    name: 'sso-login',
    query: {
      ...(character.value ? { character: character.value.id } : {}),
      scope: [...new Set([...(character.value?.scopes ?? []), scope])].join(' '),
      redirect: route.fullPath,
    },
  });
  /** 还差哪一步才能列出角色的地点 */
  const need = computed<'login' | 'grantAssets' | 'loadAssets' | 'grantStructures' | undefined>(() => {
    if (!character.value) return 'login';
    if (!data.value?.assets) return has(SCOPE_ASSETS) ? 'loadAssets' : 'grantAssets';
    if (!has(SCOPE_STRUCTURES) && locationIds.value.some(isStructureId)) return 'grantStructures';
    return undefined;
  });
  const needLink = computed(() =>
    need.value === 'loadAssets' || !need.value ? undefined : grant(need.value === 'grantStructures' ? SCOPE_STRUCTURES : SCOPE_ASSETS),
  );
  const readAssets = () => character.value && characters.refresh(character.value.id, 'assets');
  const reading = computed(() => (character.value ? characters.statusOf(character.value.id, 'assets').loading : false));

  return { mine, hidden, loading, failed, found, searching, search, need, needLink, readAssets, reading };
}
