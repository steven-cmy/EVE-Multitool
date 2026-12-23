import { defineModule } from '@/core/modules/manifest';
import routes from './routes';

export default defineModule({
  id: 'overview',
  routes,
  nav: [
    {
      route: 'overview',
      order: 120,
      icon: 10932,
      section: 'setup',
      group: 'combat',
      title: 'overview.title',
      card: { title: 'home.cards.overview.title', desc: 'home.cards.overview.desc' },
    },
  ],
});
