import { defineModule } from '@/core/modules/manifest';
import routes from './routes';

export default defineModule({
  id: 'epoch',
  routes,
  nav: [
    {
      route: 'epoch',
      order: 110,
      icon: 1392,
      group: 'time',
      title: 'epoch.title',
      card: { title: 'home.cards.epoch.title', desc: 'home.cards.epoch.desc' },
    },
  ],
});
