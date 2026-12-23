import { defineModule } from '@/core/modules/manifest';
import routes from './routes';

export default defineModule({
  id: 'intel',
  routes,
  nav: [
    {
      route: 'intel',
      order: 110,
      icon: 21599,
      section: 'battle',
      group: 'combat',
      title: 'intel.title',
      card: { title: 'intel.card.title', desc: 'intel.card.desc' },
    },
  ],
});
