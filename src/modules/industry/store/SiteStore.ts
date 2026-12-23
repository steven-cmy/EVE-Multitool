import { computed, ref, watch } from 'vue';
import { defineStore } from 'pinia';
import { useTokenStore } from '@/core/sso/TokenStore';
import { blueprintSetup } from '@/modules/industry/domain/blueprints/setup';
import { reactionSetup } from '@/modules/industry/domain/jobs/reaction/setup';
import { industrySetup } from '@/modules/industry/domain/setup';
import {
  DEFAULT_TAX_PERCENT,
  engineeringKind,
  isPlayerSite,
  ownerFromSetups,
  parseOwner,
  reactionKind,
  siteKey,
  siteSupports,
  type ProductionSite,
  type SiteFamily,
  type SiteManual,
  type SiteOwner,
  type StockScope,
} from '@/modules/industry/domain/site';

export const SITE_KEY = 'industry-site-v1';
const GUEST = 'guest';

interface Stored {
  /** 还没设过的角色从这一份开始 */
  base: SiteOwner;
  owners: Record<string, SiteOwner>;
}

const read = (): Stored => {
  let raw: { base?: unknown; owners?: Record<string, unknown> } = {};
  try {
    raw = JSON.parse(localStorage.getItem(SITE_KEY) ?? '{}') ?? {};
  } catch {
    // 存储坏了当作没有
  }
  const base = parseOwner(raw.base, ownerFromSetups(industrySetup(), reactionSetup()));
  const owners = Object.entries(raw.owners && typeof raw.owners === 'object' ? raw.owners : {});
  return { base, owners: Object.fromEntries(owners.map(([key, value]) => [key, parseOwner(value, base)])) };
};

/**
 * 生产地点：所有工业活动共用，按角色分开记，没登录时是单独一份。
 * 选定的星系、建筑、税和改装件写进制造、图纸类、反应各自的设置，计算仍然只读那几份设置。
 */
export const useSiteStore = defineStore('IndustrySiteStore', () => {
  const tokens = useTokenStore();
  const stored = ref<Stored>(read());
  const ownerKey = computed(() => (tokens.activeId ? String(tokens.activeId) : GUEST));
  const owner = computed(() => stored.value.owners[ownerKey.value] ?? stored.value.base);

  const siteOf = (family: SiteFamily) => owner.value.sites[family];
  const manualOf = (site: ProductionSite): SiteManual => owner.value.manual[siteKey(site)] ?? {};

  const apply = () => {
    const engineering = siteOf('engineering');
    const manual = manualOf(engineering);
    const structure = engineeringKind(engineering.typeId);
    const common = {
      systemId: engineering.systemId,
      structure,
      taxPercent: manual.taxPercent ?? DEFAULT_TAX_PERCENT,
      rigs: isPlayerSite(engineering) ? [...(manual.rigs ?? [])] : [],
    };
    Object.assign(industrySetup(), common, { facilityTypeId: isPlayerSite(engineering) ? engineering.typeId : undefined });
    Object.assign(blueprintSetup(), common, { rigs: [...common.rigs] });

    const reaction = siteOf('reaction');
    const reactionManual = manualOf(reaction);
    Object.assign(reactionSetup(), {
      systemId: reaction.systemId,
      structure: reactionKind(reaction.typeId) ?? 'athanor',
      taxPercent: reactionManual.taxPercent ?? DEFAULT_TAX_PERCENT,
      rigs: [...(reactionManual.rigs ?? [])],
    });
  };
  watch(owner, apply, { immediate: true, deep: true, flush: 'sync' });

  const save = () => {
    try {
      localStorage.setItem(SITE_KEY, JSON.stringify(stored.value));
    } catch {
      // 忽略存储错误
    }
  };
  // base 取自原来的设置，而那几份设置马上会被写成当前地点的值，所以先存下来
  save();

  /** 改当前角色的那一份：第一次改时从 base 复制出来 */
  const update = (patch: Partial<SiteOwner>) => {
    const next: SiteOwner = { ...(JSON.parse(JSON.stringify(owner.value)) as SiteOwner), ...patch };
    stored.value.owners = { ...stored.value.owners, [ownerKey.value]: next };
    save();
  };

  const select = (family: SiteFamily, site: ProductionSite) => {
    if (siteSupports(family, site)) update({ sites: { ...owner.value.sites, [family]: { ...site } } });
  };
  /** 记住手填的税和改装件；传 undefined 的项表示恢复成没填 */
  const setManual = (site: ProductionSite, manual: SiteManual) =>
    update({ manual: { ...owner.value.manual, [siteKey(site)]: JSON.parse(JSON.stringify(manual)) as SiteManual } });
  const setStockScope = (stockScope: StockScope) => update({ stockScope });

  return { owner, siteOf, manualOf, select, setManual, setStockScope };
});
