import { BuildingFactory, Sitemap } from '@vicons/tabler';
import { BLUEPRINT_CATEGORY, byFlags } from '@/core/modules/typeTabs';
import { defineModule } from '@/core/modules/manifest';
import routes from './routes';

export default defineModule({
  id: 'industry',
  optional: true,
  routes,
  nav: [
    {
      route: 'industry',
      order: 60,
      eveIcon: 35825,
      section: 'manufacturing',
      icon: BuildingFactory,
      group: 'production',
      title: 'industry.title',
      card: { title: 'home.cards.industry.title', desc: 'home.cards.industry.desc' },
      // 旧的独立页面已重定向到工业页：这些路由名仍高亮「工业」，最近使用记录里的旧名字也能对上
      subRoutes: ['research', 'copying', 'invention', 'reverse-engineering', 'reaction'],
    },
    {
      route: 'industry-plan',
      order: 70,
      section: 'planning',
      icon: Sitemap,
      group: 'production',
      title: 'plan.title',
      card: { title: 'home.cards.plan.title', desc: 'home.cards.plan.desc' },
    },
  ],
  // 载入工业共用档案；首次会把旧的 industry-params 迁移成档案
  setup: async () => {
    const { useProfileStore } = await import('./store/ProfileStore');
    await useProfileStore().load();
  },
  typeTabs: [
    {
      key: 'industry',
      labelKey: 'types.tabs.industry',
      order: 30,
      component: () => import('./ui/typeTabs/IndustryTab.vue'),
      supported: (ctx) =>
        ctx.categoryID !== BLUEPRINT_CATEGORY &&
        byFlags(ctx.type.typeID, (flags) => flags.manufacturing || flags.reaction),
    },
    {
      key: 'process',
      labelKey: 'types.tabs.process',
      order: 40,
      component: () => import('./ui/typeTabs/ProcessTab.vue'),
      supported: (ctx) => ctx.categoryID === BLUEPRINT_CATEGORY,
    },
  ],
});
