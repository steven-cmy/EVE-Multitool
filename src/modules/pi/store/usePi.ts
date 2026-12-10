import { computed, onMounted, ref, watch } from 'vue';
import { getPlanetSchematics, getSearchRowMap, searchRowName } from '@/core/sde';
import type { SdeSearchRow } from '@/core/sde';
import { useCharacterStore } from '@/modules/character/store/CharacterStore';
import { useLanguageStore } from '@/core/settings/LanguageStore';
import { useItemPrices } from '@/shared/market/useItemPrices';
import { useProfileStore } from '@/modules/industry/store/ProfileStore';
import { useTokenStore } from '@/core/sso/TokenStore';
import { buildPiGraph, type PiGraph } from '@/modules/pi/domain/graph';
import { PI_SKILL, commandCenterAt, maxColonies, maxCommandCenterLevel, remoteSensingRangeLy } from '@/modules/pi/domain/skills';
import { piSetup } from '@/modules/pi/domain/setup';
import { MANUAL_SOURCE_ID, levelResolver, resolveSkillSource } from '@/shared/skillLevels';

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

/** PI 的价格查询：和其它工具共用 useItemPrices */
export const usePiPrices = useItemPrices;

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
      profile.value ? { preset: profile.value.preset, skills: profile.value.skills, base: profile.value.base } : undefined,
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
