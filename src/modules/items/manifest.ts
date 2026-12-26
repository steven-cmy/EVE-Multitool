import { MODULE_CATEGORY, SHIP_CATEGORY, byFlags } from '@/core/modules/typeTabs';
import { defineModule } from '@/core/modules/manifest';
import type { TypeTabDef } from '@/core/modules/typeTabs';
import routes from './routes';

/** 恒星、虫洞效应的恒星 */
const STAR_GROUPS = [6, 995];

/**
 * 3D 预览，只在本地开发时有（数据来自 scripts/model-preview 的开发服务器接口）。
 * 条件写在这里，正式构建会把整段连同预览代码一起去掉。
 */
const previewTabs: TypeTabDef[] = import.meta.env.DEV
  ? [
      {
        key: 'preview',
        labelKey: 'types.tabs.preview',
        order: 5,
        component: () => import('./ui/tabs/PreviewTab.vue'),
        supported: async (ctx) =>
          Boolean(await (await import('./ui/preview/modelApi')).modelSubject(ctx.type.typeID)),
      },
      {
        key: 'bodyPreview',
        labelKey: 'types.tabs.preview',
        order: 5,
        component: () => import('./ui/preview/body/BodyTab.vue'),
        supported: async (ctx) =>
          (STAR_GROUPS.includes(ctx.type.groupID)
            ? Boolean(ctx.type.graphicID)
            : (await import('./ui/preview/body/samples')).hasSample(ctx.type.typeID)) &&
          (await import('./ui/preview/modelApi')).hasBodies(),
      },
    ]
  : [];

export default defineModule({
  id: 'items',
  routes,
  nav: [
    {
      route: 'market',
      order: 10,
      icon: 'market',
      group: 'items',
      title: 'browse.title',
      card: { title: 'home.cards.items.title', desc: 'home.cards.items.desc' },
      subRoutes: ['market-group', 'categories', 'category', 'group', 'types-showinfo'],
    },
  ],
  typeTabs: [
    ...previewTabs,
    {
      key: 'variations',
      labelKey: 'types.tabs.variations',
      order: 8,
      component: () => import('./ui/tabs/VariationsTab.vue'),
      supported: async (ctx) => {
        try {
          const { loadVariationIndex, variationsOf } = await import('@/core/sde/variations');
          return (
            variationsOf(await loadVariationIndex(), ctx.type.typeID, ctx.showUnpublished).length >
            0
          );
        } catch (error) {
          // 多数物品没有衍生型，索引读不到时不显示，免得每个物品都多一个空标签
          console.error('[type tabs] cannot read type-variations.json, hiding the tab:', error);
          return false;
        }
      },
    },
    {
      key: 'usedBy',
      labelKey: 'types.tabs.usedBy',
      order: 10,
      component: () => import('./ui/tabs/UsedByTab.vue'),
      supported: (ctx) => ctx.type.published && byFlags(ctx.type.typeID, (flags) => flags.usedBy),
    },
    {
      key: 'usedWith',
      labelKey: 'types.tabs.usedWith',
      order: 20,
      component: () => import('./ui/tabs/UsedWithTab.vue'),
      supported: (ctx) =>
        ctx.type.published &&
        (ctx.categoryID === SHIP_CATEGORY || ctx.categoryID === MODULE_CATEGORY) &&
        byFlags(ctx.type.typeID, (flags) => flags.usedWith),
    },
    {
      key: 'refinesInto',
      labelKey: 'types.tabs.refinesInto',
      order: 24,
      component: () => import('./ui/tabs/RefinesIntoTab.vue'),
      supported: (ctx) =>
        ctx.type.published && byFlags(ctx.type.typeID, (flags) => flags.refinesInto),
    },
    {
      key: 'refinedFrom',
      labelKey: 'types.tabs.refinedFrom',
      order: 25,
      component: () => import('./ui/tabs/RefinedFromTab.vue'),
      supported: (ctx) =>
        ctx.type.published && byFlags(ctx.type.typeID, (flags) => flags.refinedFrom),
    },
    {
      key: 'lpOffers',
      labelKey: 'types.tabs.lpOffers',
      order: 30,
      component: () => import('./ui/tabs/LpOffersTab.vue'),
      // 只在确实能兑换时显示，所以和 byFlags 相反：清单读不到时不显示标签
      supported: async (ctx) => {
        try {
          const { hasLpOffers } = await import('@/core/backend/loyalty');
          return await hasLpOffers(ctx.type.typeID);
        } catch (error) {
          console.error('[type tabs] cannot read the LP store item list, hiding the tab:', error);
          return false;
        }
      },
    },
  ],
});
