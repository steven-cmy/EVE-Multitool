import { Map2, Planet } from '@vicons/tabler';
import { defineModule } from '@/core/modules/manifest';
import routes from './routes';

export default defineModule({
  id: 'map',
  routes,
  nav: [
    {
      route: 'map',
      order: 130,
      icon: Map2,
      group: 'navigation',
      title: 'map.title',
      card: { title: 'home.cards.map.title', desc: 'home.cards.map.desc' },
    },
    {
      route: 'system-map',
      order: 131,
      icon: Planet,
      group: 'navigation',
      title: 'map.local.title',
      card: { title: 'home.cards.systemMap.title', desc: 'home.cards.systemMap.desc' },
    },
  ],
});
