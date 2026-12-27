import { defineModule } from '@/core/modules/manifest';
import routes from './routes';
import { isPiCategory } from './domain/entry';

export default defineModule({
  id: 'pi',
  routes,
  nav: [
    {
      route: 'pi',
      order: 50,
      section: 'materials',
      icon: 'planets',
      group: 'production',
      title: 'pi.title',
      card: { title: 'home.cards.pi.title', desc: 'home.cards.pi.desc' },
    },
  ],
  typeTabs: [
    {
      key: 'pi',
      labelKey: 'types.tabs.pi',
      order: 50,
      component: () => import('./ui/PiTab.vue'),
      supported: (ctx) => ctx.type.published && isPiCategory(ctx.categoryID),
    },
  ],
});
