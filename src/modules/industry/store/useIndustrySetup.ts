import { computed, onMounted, ref, watch, type Ref } from 'vue';
import {
  getEngineeringBonuses,
  getIndustrySystems,
  getRigBonuses,
  getRigFitInfo,
  getSkillBonus,
  getStructureRigSlots,
  getSystemRow,
  type SdeSystemSearchRow,
  type SystemCostIndices,
} from '@/core/industry';
import { getReferencePrices } from '@/core/capabilities/prices';
import { getType, listTypeIdsByGroup, type SdeType } from '@/core/sde';
import { useCharacterStore } from '@/modules/character/store/CharacterStore';
import { useProfileStore } from '@/modules/industry/store/ProfileStore';
import { useTokenStore } from '@/core/sso/TokenStore';
import { securityClassOf } from '@/modules/industry/domain/blueprints/science';
import {
  ADVANCED_INDUSTRY_SKILL_TYPE_ID,
  ADVANCED_INDUSTRY_TIME_ATTRIBUTE_ID,
  INDUSTRY_SKILL_TYPE_ID,
  INDUSTRY_TIME_ATTRIBUTE_ID,
  STRUCTURE_TYPE_IDS,
} from '@/modules/industry/domain/constants';
import {
  MANUFACTURING_RIG_GROUP_IDS,
  STRUCTURE_CALIBRATION_FALLBACK,
  STRUCTURE_RIG_SIZE_FALLBACK,
  combineRigs,
  totalCalibration,
  type ManufacturingRigBonus,
  type RigProduct,
} from '@/modules/industry/domain/rigs';
import { industrySetup } from '@/modules/industry/domain/setup';
import { MANUAL_SOURCE_ID, levelResolver, resolveSkillSource } from '@/shared/skillLevels';

export interface RigCatalogEntry extends ManufacturingRigBonus {
  name: SdeType['name'];
  /** 改装件尺寸（1547）：2 M / 3 L / 4 XL */
  size: number;
  calibration: number;
}

/**
 * 制造工具的设置与外部数据：技能来源（登录取 ESI 角色技能，未登录按全 V，可手填 / 一键预设）、
 * 建筑加成与改装件（读 SDE，不写死数值）、星系安等与制造成本指数（ESI，整表缓存）、调整价（EIV 用）。
 * product 是当前要造的产物，用来判断哪些改装件对它生效。
 */
export function useIndustrySetup(product: Ref<RigProduct | undefined>) {
  const setup = industrySetup();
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
  /** 手填口径下一键把制造相关技能设成同一等级（预设） */
  const applyPreset = (value: number) => {
    setup.manualLevels = {
      ...setup.manualLevels,
      [INDUSTRY_SKILL_TYPE_ID]: value,
      [ADVANCED_INDUSTRY_SKILL_TYPE_ID]: value,
    };
  };

  // ---- 技能每级加成（SDE） ----
  const industryPerLevel = ref(-4);
  const advancedPerLevel = ref(-3);
  onMounted(async () => {
    const [industry, advanced] = await Promise.all([
      getSkillBonus(INDUSTRY_SKILL_TYPE_ID, INDUSTRY_TIME_ATTRIBUTE_ID).catch(() => -4),
      getSkillBonus(ADVANCED_INDUSTRY_SKILL_TYPE_ID, ADVANCED_INDUSTRY_TIME_ATTRIBUTE_ID).catch(() => -3),
    ]);
    industryPerLevel.value = industry;
    advancedPerLevel.value = advanced;
  });

  // ---- 建筑：材料 / 费用 / 时间系数，改装件尺寸与校准 ----
  const structureBonuses = ref({ material: 1, cost: 1, time: 1 });
  const structureSlots = ref({ size: 0, calibration: 0 });
  watch(
    () => setup.structure,
    async (kind) => {
      const typeID = STRUCTURE_TYPE_IDS[kind];
      if (!typeID) {
        structureBonuses.value = { material: 1, cost: 1, time: 1 };
        structureSlots.value = { size: 0, calibration: 0 };
        return;
      }
      const [bonuses, slots] = await Promise.all([
        getEngineeringBonuses(typeID).catch(() => ({ material: 1, cost: 1, time: 1 })),
        getStructureRigSlots(typeID).catch(() => ({
          size: STRUCTURE_RIG_SIZE_FALLBACK[kind as 'raitaru'],
          calibration: STRUCTURE_CALIBRATION_FALLBACK[kind as 'raitaru'],
        })),
      ]);
      if (setup.structure !== kind) return;
      structureBonuses.value = bonuses;
      structureSlots.value = slots;
    },
    { immediate: true },
  );

  // ---- 改装件目录：从 SDE 按组列出（不写死 typeID），只在装了建筑时才读 ----
  const catalog = ref<Map<number, RigCatalogEntry>>(new Map());
  const catalogLoading = ref(false);
  let catalogPromise: Promise<void> | undefined;
  const loadCatalog = (): Promise<void> => {
    if (catalogPromise) return catalogPromise;
    catalogLoading.value = true;
    catalogPromise = (async () => {
      const ids = (
        await Promise.all(MANUFACTURING_RIG_GROUP_IDS.map((groupID) => listTypeIdsByGroup(groupID, false).catch(() => [])))
      ).flat();
      const entries = await Promise.all(
        ids.map(async (typeID) => {
          const [type, bonus, fit] = await Promise.all([
            getType(typeID),
            getRigBonuses(typeID).catch(() => undefined),
            getRigFitInfo(typeID).catch(() => undefined),
          ]);
          if (!type || !bonus || !fit) return undefined;
          return [typeID, { typeID, groupID: type.groupID, name: type.name, ...bonus, size: fit.size, calibration: fit.calibration }] as const;
        }),
      );
      catalog.value = new Map(entries.flatMap((entry) => (entry ? [entry] : [])));
      catalogLoading.value = false;
    })().catch(() => {
      catalogLoading.value = false;
      catalogPromise = undefined;
    });
    return catalogPromise;
  };
  watch(
    () => setup.structure,
    (kind) => {
      if (kind !== 'npc') void loadCatalog();
    },
    { immediate: true },
  );
  /** 当前建筑能装的改装件（尺寸一致） */
  const fittableRigs = computed(() => {
    if (setup.structure === 'npc') return [];
    const size = structureSlots.value.size;
    return [...catalog.value.values()].filter((rig) => rig.size === size);
  });
  const installedRigs = computed(() =>
    setup.rigs.flatMap((id) => {
      const rig = catalog.value.get(id);
      return rig && rig.size === structureSlots.value.size ? [rig] : [];
    }),
  );
  const calibrationUsed = computed(() => totalCalibration(installedRigs.value.map((rig) => rig.calibration)));
  const calibrationOver = computed(
    () => structureSlots.value.calibration > 0 && calibrationUsed.value > structureSlots.value.calibration,
  );

  // ---- 星系 ----
  const systemRow = ref<SdeSystemSearchRow>();
  watch(
    () => setup.systemId,
    async (id) => {
      const row = await getSystemRow(id).catch(() => undefined);
      if (id === setup.systemId) systemRow.value = row;
    },
    { immediate: true },
  );
  const securityStatus = computed(() => systemRow.value?.[4] ?? 1);
  const security = computed(() => securityClassOf(securityStatus.value));

  const costIndices = ref<SystemCostIndices>();
  const indexError = ref(false);
  watch(
    () => setup.systemId,
    async (id) => {
      try {
        const all = await getIndustrySystems();
        if (id === setup.systemId) costIndices.value = all.get(id);
        indexError.value = false;
      } catch {
        indexError.value = true;
      }
    },
    { immediate: true },
  );
  const costIndex = computed(() => costIndices.value?.manufacturing ?? 0);

  const adjustedPrices = ref<Map<number, number>>(new Map());
  const pricesError = ref(false);
  onMounted(async () => {
    try {
      const refs = await getReferencePrices();
      adjustedPrices.value = new Map([...refs.entries()].map(([id, price]) => [id, price.adjustedPrice]));
    } catch {
      pricesError.value = true;
    }
  });

  /** 已装改装件对当前产物合并后的系数 */
  const rigFactors = computed(() =>
    product.value
      ? combineRigs(installedRigs.value, product.value, security.value)
      : { material: 1, time: 1, cost: 1, applied: [] as number[] },
  );

  return {
    setup,
    source,
    profile,
    level,
    profiles,
    applyPreset,
    industryPerLevel,
    advancedPerLevel,
    structureBonuses,
    structureSlots,
    catalog,
    catalogLoading,
    fittableRigs,
    installedRigs,
    calibrationUsed,
    calibrationOver,
    systemRow,
    securityStatus,
    security,
    costIndex,
    indexError,
    adjustedPrices,
    pricesError,
    rigFactors,
  };
}
