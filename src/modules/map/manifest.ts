import { defineModule } from '@/core/modules/manifest';
import routes from './routes';

export default defineModule({
  id: 'map',
  routes,
  nav: [
    {
      route: 'map',
      order: 130,
      icon: 'map',
      group: 'navigation',
      title: 'map.title',
      card: { title: 'home.cards.map.title', desc: 'home.cards.map.desc' },
    },
  ],
});
