import { defineModule } from '@/core/modules/manifest';
import routes from './routes';

/** SDE 里「母星」分类：控制塔和其他母星建筑 */
const STARBASE_CATEGORY = 23;

export default defineModule({
  id: 'starbase',
  routes,
  nav: [
    {
      route: 'starbase',
      order: 85,
      icon: 'structurebrowser',
      section: 'setup',
      group: 'combat',
      title: 'starbase.title',
      card: { title: 'home.cards.starbase.title', desc: 'home.cards.starbase.desc' },
    },
  ],
  typeTabs: [
    {
      key: 'starbase',
      labelKey: 'starbase.tab',
      order: 80,
      component: () => import('./ui/StarbaseTab.vue'),
      supported: (ctx) => ctx.type.published && ctx.categoryID === STARBASE_CATEGORY,
    },
  ],
});
