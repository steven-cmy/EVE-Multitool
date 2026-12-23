import { computed, onMounted, ref, watch } from 'vue';
import {
  getIndustrySystems,
  getReactionRigBonuses,
  getReactionStructureTime,
  getSkillBonus,
  getSystemRow,
  type SdeSystemSearchRow,
  type SystemCostIndices,
} from '@/core/industry';
import { getReferencePrices } from '@/core/capabilities/prices';
import { ensureReactionRigDefs, useReactionRigDefs } from '@/modules/industry/store/useReactionRigDefs';
import { useCharacterStore } from '@/modules/character';
import { useProfileStore } from '@/modules/industry/store/ProfileStore';
import { useTokenStore } from '@/core/sso/TokenStore';
import { SCC_SURCHARGE } from '@/modules/industry/domain/constants';
import { MANUAL_SOURCE_ID, levelResolver, resolveSkillSource } from '@/shared/skillLevels';
import {
  REACTION_ATTRIBUTE,
  REACTION_COST_ACTIVITY,
  REACTION_FALLBACK,
  REACTION_SKILL,
  REACTION_STRUCTURE_TYPE_IDS,
  fallbackRigBonus,
  reactionBlocked,
  securityClassOf,
  type ReactionParams,
  type ReactionRigBonus,
} from '@/modules/industry/domain/jobs/reaction/reaction';
import { useSiteStore } from '@/modules/industry/store/SiteStore';
import { useSkillChoiceStore } from '@/modules/industry/store/SkillChoiceStore';
import { profileSkillLevel } from '@/modules/industry/domain/plan/skills';
import { reactionSetup } from '@/modules/industry/domain/jobs/reaction/setup';

/**
 * 反应工具的设置与外部数据：技能来源（登录取 ESI 角色技能，未登录按全 V，可手填）、
 * 建筑 / 改装件 / 技能加成（读 SDE，读不到用后备值）、星系安等与反应成本指数（ESI，整表缓存）、调整价（EIV 用）。
 */
export function useReactionSetup() {
  const setup = reactionSetup();
  useSiteStore();
  useSkillChoiceStore();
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
  const level = computed(() => {
    const chosen = profile.value;
    return chosen
      ? (skillID: number | undefined) => (skillID === undefined ? 0 : profileSkillLevel(chosen, skillID))
      : levelResolver(undefined, setup.manualLevels);
  });

  // ---- SDE：建筑时间系数 / 技能每级加成 / 改装件加成 ----
  const structureTime = ref(REACTION_FALLBACK.structureTime[setup.structure]);
  watch(
    () => setup.structure,
    async (kind) => {
      structureTime.value = REACTION_FALLBACK.structureTime[kind];
      const value = await getReactionStructureTime(REACTION_STRUCTURE_TYPE_IDS[kind]).catch(() => undefined);
      if (value !== undefined && setup.structure === kind) structureTime.value = value;
    },
    { immediate: true },
  );
  const skillPercentPerLevel = ref(REACTION_FALLBACK.skillTimePercentPerLevel);
  onMounted(async () => {
    const value = await getSkillBonus(REACTION_SKILL.reactions, REACTION_ATTRIBUTE.skillTimePerLevel).catch(() => 0);
    if (value !== 0) skillPercentPerLevel.value = value;
  });
  const rigDefs = useReactionRigDefs();
  const rigBonuses = ref<Map<number, ReactionRigBonus>>(new Map(rigDefs.value.map((def) => [def.typeID, fallbackRigBonus(def)])));
  onMounted(async () => {
    const entries = await Promise.all(
      (await ensureReactionRigDefs()).map(async (def) => {
        const attrs = await getReactionRigBonuses(def.typeID).catch(() => undefined);
        return [
          def.typeID,
          attrs ? { typeID: def.typeID, kinds: def.kinds, ...attrs } : fallbackRigBonus(def),
        ] as const;
      }),
    );
    rigBonuses.value = new Map(entries);
  });
  const rigs = computed(() => setup.rigs.flatMap((id) => rigBonuses.value.get(id) ?? []));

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
  const securityStatus = computed(() => systemRow.value?.[4] ?? 0);
  const security = computed(() => securityClassOf(securityStatus.value));
  /** 高安不能做反应：星系还没读到时不报 */
  const blocked = computed(() => !!systemRow.value && reactionBlocked(securityStatus.value));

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
  const costIndex = computed(() => costIndices.value?.[REACTION_COST_ACTIVITY] ?? 0);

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

  const params = computed<ReactionParams>(() => ({
    reactionsLevel: level.value(REACTION_SKILL.reactions),
    skillPercentPerLevel: skillPercentPerLevel.value,
    structureTime: structureTime.value,
    rigs: rigs.value,
    security: security.value,
    costIndex: costIndex.value,
    facilityTax: setup.taxPercent / 100,
    sccSurcharge: SCC_SURCHARGE,
    adjustedPrices: adjustedPrices.value,
  }));

  return {
    setup,
    source,
    profile,
    level,
    profiles,
    structureTime,
    skillPercentPerLevel,
    rigBonuses,
    rigs,
    systemRow,
    securityStatus,
    security,
    blocked,
    costIndex,
    adjustedPrices,
    indexError,
    pricesError,
    params,
  };
}
