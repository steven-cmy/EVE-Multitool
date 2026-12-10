import { Clock } from '@vicons/tabler';
import { defineModule } from '@/core/modules/manifest';
import routes from './routes';

export default defineModule({
  id: 'epoch',
  optional: true,
  routes,
  nav: [
    {
      route: 'epoch',
      order: 110,
      icon: Clock,
      group: 'time',
      title: 'epoch.title',
      card: { title: 'home.cards.epoch.title', desc: 'home.cards.epoch.desc' },
    },
  ],
});
