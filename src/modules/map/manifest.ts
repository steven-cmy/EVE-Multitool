import { Map2 } from '@vicons/tabler';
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
  ],
});
