import { Diamond } from '@vicons/tabler';
import { defineModule } from '@/core/modules/manifest';
import routes from './routes';
import { miningEntryKind } from './domain/entry';

export default defineModule({
  id: 'mining',
  optional: true,
  routes,
  nav: [
    {
      route: 'mining',
      order: 30,
      eveIcon: 22544,
      section: 'materials',
      icon: Diamond,
      group: 'production',
      title: 'mining.title',
      card: { title: 'home.cards.mining.title', desc: 'home.cards.mining.desc' },
    },
  ],
  typeTabs: [
    {
      key: 'mine',
      labelKey: 'types.tabs.mine',
      order: 60,
      component: () => import('./ui/MineTab.vue'),
      supported: (ctx) =>
        ctx.type.published && miningEntryKind(ctx.categoryID, ctx.type.groupID) !== undefined,
    },
  ],
});
