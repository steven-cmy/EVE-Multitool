import { defineModule } from '@/core/modules/manifest';
import routes from './routes';

/** SDE 里「虫洞」物品组 */
const WORMHOLE_GROUP = 988;

export default defineModule({
  id: 'wormhole',
  routes,
  nav: [
    {
      route: 'wormhole',
      order: 140,
      icon: 'wormholes',
      group: 'navigation',
      title: 'wormhole.title',
      card: { title: 'home.cards.wormhole.title', desc: 'home.cards.wormhole.desc' },
      subRoutes: ['wormhole-identify', 'wormhole-types', 'wormhole-type', 'wormhole-system'],
    },
  ],
  typeTabs: [
    {
      key: 'wormhole',
      labelKey: 'wormhole.tab',
      order: 70,
      primary: true,
      component: () => import('./ui/WormholeTab.vue'),
      supported: (ctx) => ctx.type.groupID === WORMHOLE_GROUP,
    },
  ],
});
