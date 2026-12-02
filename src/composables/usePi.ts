import { computed, onMounted, ref, watch, type Ref } from 'vue';
import { getMarketStatsBatch, type MarketStats } from '@/api/market';
import { getPlanetSchematics, getSearchRowMap, searchRowName } from '@/api/sde';
import type { SdeSearchRow } from '@/api/sde';
import { useCharacterStore } from '@/stores/CharacterStore';
import { useLanguageStore } from '@/stores/LanguageStore';
import { useMarketStore } from '@/stores/MarketStore';
import { useProfileStore } from '@/stores/ProfileStore';
import { useTokenStore } from '@/stores/TokenStore';
import { basisPrice, type PriceBasis } from '@/tools/market/priceBasis';
import { buildPiGraph, type PiGraph } from '@/tools/pi/graph';
import { PI_SKILL, commandCenterAt, maxColonies, maxCommandCenterLevel, remoteSensingRangeLy } from '@/tools/pi/skills';
import { piSetup } from '@/tools/pi/setup';
import { MANUAL_SOURCE_ID, levelResolver, resolveSkillSource } from '@/tools/reprocess/skills';

/** 配方图（SDE planetSchematics）+ 物品名查询（用搜索索引，不逐个请求） */
export function usePiGraph() {
  const lang = computed(() => useLanguageStore().getShortLocale() ?? 'en');
  const graph = ref<PiGraph>();
  const error = ref<string>();
  const rows = ref<Map<number, SdeSearchRow>>(new Map());
  onMounted(async () => {
    try {
      const [records, map] = await Promise.all([getPlanetSchematics(), getSearchRowMap()]);
      graph.value = buildPiGraph(records);
      rows.value = map;
    } catch (e) {
      error.value = (e as Error).message;
    }
  });
  const nameOf = (typeID: number): string => {
    const row = rows.value.get(typeID);
    return row ? searchRowName(row, lang.value) : String(typeID);
  };
  return { graph, error, nameOf };
}

/** 一批物品的价格：随地点 / 口径变化重取（门面有 5 分钟缓存与并发合并），取不到的不在 Map 里 */
export function usePiPrices(ids: Ref<number[]>, basis: Ref<PriceBasis>) {
  const market = useMarketStore();
  const stats = ref<Map<number, MarketStats>>(new Map());
  const loading = ref(false);
  let token = 0;
  const load = async () => {
    const mine = ++token;
    const list = [...new Set(ids.value)];
    if (list.length === 0) {
      stats.value = new Map();
      return;
    }
    loading.value = true;
    try {
      const result = await getMarketStatsBatch(
        { regionId: market.location.regionId, stationId: market.location.stationId },
        list,
      ).catch(() => new Map<number, MarketStats>());
      if (mine === token) stats.value = result;
    } finally {
      if (mine === token) loading.value = false;
    }
  };
  watch([() => [...ids.value].sort().join(','), () => market.location.regionId, () => market.location.stationId], load, {
    immediate: true,
  });
  const prices = computed(() => {
    const map = new Map<number, number>();
    for (const id of ids.value) {
      const value = basisPrice(stats.value.get(id), basis.value);
      if (value > 0) map.set(id, value);
    }
    return map;
  });
  return { prices, loading };
}

/** PI 技能等级：与采矿、精炼同一套来源逻辑（登录取 ESI 角色技能，未登录按全 V，可手填） */
export function usePiSkills() {
  const setup = piSetup();
  const tokens = useTokenStore();
  const characters = useCharacterStore();
  const profiles = useProfileStore();
  const esiSkills = computed(() => (tokens.activeId ? characters.data[tokens.activeId]?.skills : undefined));
  watch(
    () => tokens.activeId,
    (id) => {
      if (id) void characters.load(id);
    },
    { immediate: true },
  );
  const source = computed(() =>
    resolveSkillSource({
      activeCharacterId: tokens.activeId ?? undefined,
      chosenId: setup.profileChosen ? setup.profileId : undefined,
      profileIds: profiles.characters.map((entry) => entry.id),
      hasEsiSkills: !!esiSkills.value,
    }),
  );
  const profile = computed(() =>
    source.value.id === MANUAL_SOURCE_ID ? undefined : profiles.characters.find((entry) => entry.id === source.value.id),
  );
  watch(
    () => [source.value.needsEsiProfile, esiSkills.value] as const,
    async ([needs, skills]) => {
      if (needs && skills && tokens.activeId && tokens.activeCharacter?.name) {
        await profiles.saveFromEsi(tokens.activeId, tokens.activeCharacter.name, skills);
      }
    },
    { immediate: true },
  );
  const level = computed(() =>
    levelResolver(
      profile.value ? { preset: profile.value.preset, skills: profile.value.skills } : undefined,
      setup.manualLevels,
    ),
  );
  const derived = computed(() => {
    const ccLevel = maxCommandCenterLevel(level.value(PI_SKILL.commandCenterUpgrades));
    return {
      ccLevel,
      cc: commandCenterAt(ccLevel),
      colonies: maxColonies(level.value(PI_SKILL.interplanetaryConsolidation)),
      rangeLy: remoteSensingRangeLy(level.value(PI_SKILL.remoteSensing)),
      customs: level.value(PI_SKILL.customsCodeExpertise),
    };
  });
  return { source, profile, level, derived, profiles };
}
