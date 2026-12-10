import { Flame } from '@vicons/tabler';
import { defineModule } from '@/core/modules/manifest';
import routes from './routes';

export default defineModule({
  id: 'battle-report',
  optional: true,
  routes,
  nav: [
    {
      route: 'battle-report',
      order: 100,
      eveIcon: 638,
      icon: Flame,
      group: 'combat',
      title: 'br.title',
      card: { title: 'home.cards.br.title', desc: 'home.cards.br.desc' },
    },
  ],
});
