import { FileAnalytics } from '@vicons/tabler';
import { defineModule } from '@/core/modules/manifest';
import routes from './routes';

export default defineModule({
  id: 'log-analysis',
  optional: true,
  routes,
  nav: [
    {
      route: 'log-analysis',
      order: 110,
      icon: FileAnalytics,
      group: 'combat',
      title: 'log.title',
      card: { title: 'home.cards.log.title', desc: 'home.cards.log.desc' },
    },
  ],
});
