import { Rocket } from '@vicons/tabler';
import { defineModule } from '@/core/modules/manifest';
import routes from './routes';

export default defineModule({
  id: 'fitting',
  optional: true,
  routes,
  nav: [
    {
      route: 'fitting',
      order: 80,
      eveIcon: 587,
      icon: Rocket,
      group: 'combat',
      title: 'fitting.title',
      card: { title: 'home.cards.fitting.title', desc: 'home.cards.fitting.desc' },
    },
  ],
});
