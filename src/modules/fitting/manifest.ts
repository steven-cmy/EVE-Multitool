import { defineModule } from '@/core/modules/manifest';
import routes from './routes';

export default defineModule({
  id: 'fitting',
  routes,
  nav: [
    {
      route: 'fitting',
      order: 80,
      icon: 1443,
      section: 'setup',
      group: 'combat',
      title: 'fitting.title',
      card: { title: 'home.cards.fitting.title', desc: 'home.cards.fitting.desc' },
    },
  ],
});
