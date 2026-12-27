import { defineModule } from '@/core/modules/manifest';
import routes from './routes';

export default defineModule({
  id: 'battle-report',
  routes,
  nav: [
    {
      route: 'battle-report',
      order: 100,
      icon: 'warreport',
      section: 'battle',
      group: 'combat',
      title: 'br.title',
      card: { title: 'home.cards.br.title', desc: 'home.cards.br.desc' },
    },
  ],
});
