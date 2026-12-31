import { isAuthError } from '@/core/esi/authed';
import { computed, onMounted, ref, watch } from 'vue';
import {
  getEngineeringBonuses,
  getIndustrySystems,
  getSystemRow,
  type SdeSystemSearchRow,
  type SystemCostIndices,
} from '@/core/industry';
import { getReferencePrices } from '@/core/capabilities/prices';
import { SCOPE_BLUEPRINTS } from '@/core/esi/scopes';
import type { EsiBlueprintRow } from '@/core/esi/characterData';
import { useCharacterStore } from '@/modules/character';
import { useProfileStore } from '@/modules/industry/store/ProfileStore';
import { useTokenStore } from '@/core/sso/TokenStore';
import { ALPHA_TAX, exordiumTaxOf, sccSurchargeOf } from '@/modules/industry/domain/constants';
import {
  SCIENCE_STRUCTURE_TYPE_IDS,
  STRUCTURE_SCIENCE_BONUS,
  securityClassOf,
} from '@/modules/industry/domain/blueprints/science';
import { labRigFactors } from '@/modules/industry/domain/blueprints/labRigs';
import { loadLabRigCatalog, type RigCatalogEntry } from '@/modules/industry/store/rigCatalog';
import { useSiteStore } from '@/modules/industry/store/SiteStore';
import { useSkillChoiceStore } from '@/modules/industry/store/SkillChoiceStore';
import { profileSkillLevel } from '@/modules/industry/domain/plan/skills';
import { blueprintSetup } from '@/modules/industry/domain/blueprints/setup';
import { MANUAL_SOURCE_ID, levelResolver, resolveSkillSource } from '@/shared/skillLevels';

/**
 * 图纸类工具共用：技能来源（登录取 ESI 角色技能，未登录按全 V，可手填）、设施（建筑系数取 SDE、星系成本指数取 ESI）、
 * 调整价（EIV 用）。四个工具共用同一份 `blueprintSetup()`。
 */
export function useBlueprintSetup() {
  const setup = blueprintSetup();
  // 星系、建筑、税和改装件由生产地点写进 setup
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

  // ---- 设施 ----
  const structureBonus = ref({ ...STRUCTURE_SCIENCE_BONUS[setup.structure] });
  watch(
    () => setup.structure,
    async (kind) => {
      const fallback = STRUCTURE_SCIENCE_BONUS[kind];
      structureBonus.value = { ...fallback };
      if (kind === 'npc') return;
      const bonuses = await getEngineeringBonuses(SCIENCE_STRUCTURE_TYPE_IDS[kind]).catch(() => undefined);
      if (bonuses && setup.structure === kind) structureBonus.value = { cost: bonuses.cost, time: bonuses.time };
    },
    { immediate: true },
  );

  const systemRow = ref<SdeSystemSearchRow>();
  watch(
    () => setup.systemId,
    async (id) => {
      const row = await getSystemRow(id).catch(() => undefined);
      if (id === setup.systemId) systemRow.value = row;
    },
    { immediate: true },
  );
  const security = computed(() => securityClassOf(systemRow.value?.[4] ?? 1));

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
  /** 该星系某活动的成本指数；ESI 里没有这个活动 / 星系时为 0 */
  const costIndexOf = (activity: string): number => costIndices.value?.[activity] ?? 0;

  const labCatalog = ref<Map<number, RigCatalogEntry>>(new Map());
  watch(
    () => setup.rigs.length > 0,
    async (needed) => {
      if (needed && labCatalog.value.size === 0) labCatalog.value = await loadLabRigCatalog().catch(() => new Map());
    },
    { immediate: true },
  );
  const installedRigs = computed(() => setup.rigs.flatMap((id) => labCatalog.value.get(id) ?? []));
  const rigFactorsOf = (activity: string) => labRigFactors(installedRigs.value, activity, security.value);
  /** 建筑 × 改装件的时间系数；改装件只对它管的那个活动生效 */
  const timeBonusOf = (activity: string) => structureBonus.value.time * rigFactorsOf(activity).time;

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

  const costParams = (activity: string) => ({
    costIndex: costIndexOf(activity),
    costBonus: structureBonus.value.cost * rigFactorsOf(activity).cost,
    facilityTax: setup.taxPercent / 100,
    sccSurcharge: sccSurchargeOf(activity),
    exordiumTax: exordiumTaxOf(activity, systemRow.value?.[3]),
    alphaTax: ALPHA_TAX,
    alpha: setup.alpha,
  });

  return {
    setup,
    source,
    profile,
    level,
    profiles,
    structureBonus,
    systemRow,
    security,
    costIndexOf,
    installedRigs,
    timeBonusOf,
    adjustedPrices,
    indexError,
    pricesError,
    costParams,
  };
}

/** 登录角色名下的蓝图（ESI，需要增量授权 esi-characters.read_blueprints.v1；未登录 / 未授权时为空） */
export function useOwnedBlueprints() {
  const tokens = useTokenStore();
  const store = useCharacterStore();
  const character = computed(() => tokens.activeCharacter);
  const granted = computed(() => character.value?.scopes.includes(SCOPE_BLUEPRINTS) ?? false);
  const rows = computed<EsiBlueprintRow[]>(() => (character.value ? (store.data[character.value.id]?.blueprints ?? []) : []));
  const status = computed(() => (character.value ? store.statusOf(character.value.id, 'blueprints') : undefined));
  watch(
    () => character.value?.id,
    (id) => {
      if (id) void store.load(id);
    },
    { immediate: true },
  );
  const refresh = () => character.value && store.refresh(character.value.id, 'blueprints');
  const waitMs = (now = Date.now()) => (character.value ? store.waitMs(character.value.id, 'blueprints', now) : 0);
  /** ESI 拒绝了：登录失效或权限被撤销 */
  const refused = computed(() => isAuthError(status.value?.error));
  return { character, granted, refused, rows, status, refresh, waitMs };
}
