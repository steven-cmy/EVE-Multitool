import { computed, ref, watch, type ComputedRef, type Ref } from 'vue';
import { useRoute } from 'vue-router';
import type { SdeBlueprintSkill } from '@/core/industry';
import { SCOPE_ASSETS, SCOPE_BLUEPRINTS, SCOPE_JOBS, SCOPE_SKILLS } from '@/core/esi/scopes';
import { useTokenStore } from '@/core/sso/TokenStore';
import { useCharacterStore } from '@/modules/character';
import { mergeStock, type Stock } from '@/modules/industry/domain/plan/library';
import { occupied, parseRunning } from '@/modules/industry/domain/plan/running';
import { slotCounts, type SlotPool, type SlotSkillIds } from '@/modules/industry/domain/plan/slots';
import {
  checkBlueprint,
  checkSkills,
  checkSlots,
  type BlueprintCheck,
  type BlueprintNeed,
  type SkillCheck,
  type SlotCheck,
} from '@/modules/industry/domain/readiness';
import { materialStock, type SiteFamily } from '@/modules/industry/domain/site';
import { useSiteStore } from '@/modules/industry/store/SiteStore';
import { usePlanStore } from '@/modules/industry/store/PlanStore';
import { loadSlotSkillIds } from '@/modules/industry/store/usePlanCrew';
import type { SkillSource } from '@/shared/skillLevels';

export type ReadyKind = 'skills' | 'assets' | 'blueprints' | 'jobs';
const SCOPE_OF: Record<ReadyKind, string> = {
  skills: SCOPE_SKILLS,
  assets: SCOPE_ASSETS,
  blueprints: SCOPE_BLUEPRINTS,
  jobs: SCOPE_JOBS,
};

/** 一种角色数据现在的情况：没登录 / 没授权 / 授权了还没读 / 已读到 */
export interface ReadyAccess {
  status: 'login' | 'grant' | 'load' | 'loaded';
  /** 去登录或授权的地址（login、grant 时有） */
  link?: { name: string; query: Record<string, string | number> };
  updatedAt?: number;
  loading: boolean;
  failed: boolean;
}

export interface JobReadiness {
  /** 没选蓝图：什么都不判断 */
  active: boolean;
  /** 没登录：只按设置计算，不判断有没有技能、材料和蓝图 */
  simulated: boolean;
  skills: SkillCheck[];
  blueprint?: BlueprintCheck & { typeID: number };
  slots: SlotCheck;
  /** 没有库存数据时为 undefined */
  stock: Stock | undefined;
  /** 库存只算了哪个地点；undefined = 所有位置 */
  stockPlace?: string;
  characterName?: string;
  /** 设施本身不能做这个活动的原因 */
  blocked?: string;
  access: Record<ReadyKind, ReadyAccess>;
  refresh: (kind: ReadyKind) => void;
}

/** 三种设置（制造、图纸类、反应）里这里要用的部分 */
export interface ReadinessSkillApi {
  source: Ref<SkillSource>;
  level: Ref<(skillID: number | undefined) => number>;
  setup: { manualLevels: Record<number, number> };
}

export interface ReadinessRequest {
  skills: readonly SdeBlueprintSkill[];
  blueprint?: { typeID: number; need: BlueprintNeed; runs: number };
  pool: SlotPool;
  jobs: number;
  blocked?: string;
}

/**
 * 当前任务的开工条件，数据都来自当前登录角色已读到本机的数据（不自动请求，和其他页面一样手动刷新），
 * 再加上生产计划里手填的蓝图和粘贴的库存。request 为 undefined 表示还没选蓝图。
 */
export function useJobReadiness(
  api: ReadinessSkillApi,
  request: Ref<ReadinessRequest | undefined>,
): ComputedRef<JobReadiness> {
  const route = useRoute();
  const tokens = useTokenStore();
  const characters = useCharacterStore();
  const plan = usePlanStore();
  const sites = useSiteStore();

  const character = computed(() => tokens.activeCharacter);
  watch(
    () => character.value?.id,
    (id) => {
      if (id) void characters.load(id);
    },
    { immediate: true },
  );
  const slotIds = ref<SlotSkillIds>({});
  void loadSlotSkillIds().then((ids) => (slotIds.value = ids));

  const granted = (kind: ReadyKind) => character.value?.scopes.includes(SCOPE_OF[kind]) ?? false;
  const dataOf = computed(() => (character.value ? characters.data[character.value.id] : undefined));

  const accessOf = (kind: ReadyKind): ReadyAccess => {
    const who = character.value;
    if (!who) {
      return {
        status: 'login',
        link: { name: 'sso-login', query: { scope: Object.values(SCOPE_OF).join(' '), redirect: route.fullPath } },
        loading: false,
        failed: false,
      };
    }
    const status = characters.statusOf(who.id, kind);
    const common = { updatedAt: status.updatedAt, loading: status.loading, failed: status.error !== undefined };
    if (dataOf.value?.[kind]) return { ...common, status: 'loaded' };
    if (granted(kind)) return { ...common, status: 'load' };
    return {
      ...common,
      status: 'grant',
      link: {
        name: 'sso-login',
        query: { character: who.id, scope: [...new Set([...who.scopes, SCOPE_OF[kind]])].join(' '), redirect: route.fullPath },
      },
    };
  };

  const esiLevels = computed(() => {
    const rows = dataOf.value?.skills?.skills;
    return rows && new Map(rows.map((row) => [row.skill_id, row.active_skill_level]));
  });

  /** 默认的“全 V”只是计算用的假设，不能当成角色真的会；手动口径下只认填过的技能 */
  const levelOf = (typeID: number): number | undefined => {
    const kind = api.source.value.kind;
    if (kind === 'allV') return undefined;
    // 登录角色直接看读到的技能：档案里手改的等级是计算用的假设，不代表角色真的会
    if (kind === 'esi' && esiLevels.value) return esiLevels.value.get(typeID) ?? 0;
    if (kind === 'manual' && api.setup.manualLevels[typeID] === undefined) return undefined;
    return api.level.value(typeID);
  };

  /** 材料从生产地点算；选了“所有位置”或没有具体地点时不限 */
  const stockSite = computed(() => {
    const family: SiteFamily = request.value?.pool === 'reaction' ? 'reaction' : 'engineering';
    const site = sites.siteOf(family);
    return sites.owner.stockScope === 'site' && site.id !== undefined ? site : undefined;
  });
  const stock = computed<Stock | undefined>(() => {
    const assets = dataOf.value?.assets;
    const pasted = plan.state.stock.enabled ? plan.state.stock.pasted : {};
    if (!assets) return Object.keys(pasted).length > 0 ? { ...pasted } : undefined;
    const site = stockSite.value;
    // 粘贴的库存没有地点，只在算所有位置时加上
    return site ? materialStock(assets, site.id) : mergeStock(materialStock(assets), pasted);
  });

  const slotCheck = (pool: SlotPool, need: number): SlotCheck => {
    const ids = Object.values(slotIds.value);
    const known = ids.length > 0 && ids.every((id) => levelOf(id) !== undefined);
    const max = known ? slotCounts((id) => levelOf(id) ?? 0, slotIds.value)[pool] : undefined;
    const jobs = dataOf.value?.jobs;
    // 在跑任务只属于登录角色：技能用别的档案时，占用数对不上，不拿来判断
    const own = api.source.value.kind === 'esi';
    const running = own && jobs && character.value ? occupied(parseRunning(jobs, character.value.id))[pool] : undefined;
    return checkSlots(need, max, running);
  };

  const refresh = (kind: ReadyKind) => {
    if (character.value) void characters.refresh(character.value.id, kind);
  };

  return computed<JobReadiness>(() => {
    const current = request.value;
    const wanted = current?.blueprint;
    return {
      active: !!current,
      skills: checkSkills(current?.skills ?? [], levelOf),
      blueprint: wanted
        ? { ...checkBlueprint(wanted, dataOf.value?.blueprints, plan.state.library.manual), typeID: wanted.typeID }
        : undefined,
      slots: slotCheck(current?.pool ?? 'manufacturing', current?.jobs ?? 1),
      stock: stock.value,
      simulated: !character.value,
      stockPlace: stockSite.value && (stockSite.value.name ?? String(stockSite.value.id)),
      characterName: character.value?.name,
      blocked: current?.blocked,
      access: { skills: accessOf('skills'), assets: accessOf('assets'), blueprints: accessOf('blueprints'), jobs: accessOf('jobs') },
      refresh,
    };
  });
}
