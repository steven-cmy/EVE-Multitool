import { MODULE_CATEGORY, SHIP_CATEGORY, byFlags } from '@/core/modules/typeTabs';
import { defineModule } from '@/core/modules/manifest';
import routes from './routes';

export default defineModule({
  id: 'items',
  routes,
  nav: [
    {
      route: 'market',
      order: 10,
      icon: 1042,
      group: 'items',
      title: 'browse.title',
      card: { title: 'home.cards.items.title', desc: 'home.cards.items.desc' },
      subRoutes: ['market-group', 'categories', 'category', 'group', 'types-showinfo'],
    },
  ],
  typeTabs: [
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
      supported: (ctx) => ctx.type.published && byFlags(ctx.type.typeID, (flags) => flags.refinesInto),
    },
    {
      key: 'refinedFrom',
      labelKey: 'types.tabs.refinedFrom',
      order: 25,
      component: () => import('./ui/tabs/RefinedFromTab.vue'),
      supported: (ctx) => ctx.type.published && byFlags(ctx.type.typeID, (flags) => flags.refinedFrom),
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
